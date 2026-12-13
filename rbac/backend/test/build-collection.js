// Sinh Postman collection (T01–T24 + kiểm thử bổ sung) ra ../postman/RBAC.postman_collection.json
// Chạy: node test/build-collection.js
const fs = require("fs");
const path = require("path");

// ---------- tiện ích sinh script ----------
const status = (n) => `pm.test("Status ${n}", () => pm.response.to.have.status(${n}));`;
const code = (c) => `pm.test("error.code = ${c}", () => pm.expect(pm.response.json().error.code).to.eql("${c}"));`;
const save = (varName, expr) => `pm.collectionVariables.set("${varName}", ${expr});`;
const noSecret = `pm.test("Không lộ passwordHash/_id/__v", () => { const t = pm.response.text(); pm.expect(t).to.not.include("passwordHash"); pm.expect(t).to.not.include('"_id"'); pm.expect(t).to.not.include('"__v"'); });`;
const hasDetail = (issue) =>
  `pm.test("details có issue ${issue}", () => pm.expect(pm.response.json().error.details.map(d => d.issue)).to.include("${issue}"));`;
const emptyBody = `pm.test("Không có body", () => pm.expect(pm.response.text()).to.eql(""));`;

function item(name, method, url, opts = {}) {
  const { token, body, raw, headers = [], tests = [], pre = [] } = opts;
  const header = [...headers];
  const request = { method, header, url: `{{baseUrl}}${url}` };
  request.auth = token
    ? { type: "bearer", bearer: [{ key: "token", value: `{{${token}}}`, type: "string" }] }
    : { type: "noauth" };
  if (body !== undefined || raw !== undefined) {
    header.push({ key: "Content-Type", value: "application/json" });
    request.body = {
      mode: "raw",
      raw: raw !== undefined ? raw : JSON.stringify(body, null, 2),
      options: { raw: { language: "json" } },
    };
  }
  const event = [];
  if (pre.length) event.push({ listen: "prerequest", script: { type: "text/javascript", exec: pre } });
  if (tests.length) event.push({ listen: "test", script: { type: "text/javascript", exec: tests } });
  return { name, event, request };
}

const login = (name, emailVar, pwVar, tokenVar, extraTests = []) =>
  item(name, "POST", "/auth/tokens", {
    body: { grantType: "password", email: `{{${emailVar}}}`, password: `{{${pwVar}}}` },
    tests: [
      status(200),
      `pm.test("tokenType Bearer, có accessToken, expiresIn", () => { const b = pm.response.json(); pm.expect(b.tokenType).to.eql("Bearer"); pm.expect(b.accessToken).to.be.a("string"); pm.expect(b.expiresIn).to.be.a("number"); });`,
      `pm.test("JWT payload chỉ chứa sub (+iat, exp)", () => { const p = JSON.parse(atob(pm.response.json().accessToken.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))); pm.expect(Object.keys(p).sort()).to.eql(["exp","iat","sub"]); });`,
      save(tokenVar, "pm.response.json().accessToken"),
      ...extraTests,
    ],
  });

// ---------- 0. Chuẩn bị ----------
const setup = [
  login("S1 Đăng nhập super-admin", "saEmail", "saPassword", "tokenSA"),
  login("S2 Đăng nhập user-manager", "umEmail", "umPassword", "tokenUM"),
  login("S3 Đăng nhập auditor", "auEmail", "auPassword", "tokenAU"),
  login("S4 Đăng nhập member", "mbEmail", "mbPassword", "tokenMB"),
  item("S5 GET /me (super-admin) – lưu saId", "GET", "/me", {
    token: "tokenSA",
    tests: [status(200), save("saId", "pm.response.json().id")],
  }),
  item("S6 GET /me (user-manager) – lưu umId", "GET", "/me", {
    token: "tokenUM",
    tests: [status(200), save("umId", "pm.response.json().id")],
  }),
  item("S7 GET /roles – lưu id các vai trò", "GET", "/roles?limit=100", {
    token: "tokenSA",
    tests: [
      status(200),
      `pm.response.json().data.forEach(r => pm.collectionVariables.set("role_" + r.code.replace(/-/g, "_"), r.id));`,
      `pm.test("Có đủ 4 vai trò hệ thống", () => ["super-admin","user-manager","auditor","member"].forEach(c => pm.expect(pm.response.json().data.map(r => r.code)).to.include(c)));`,
    ],
  }),
];

// ---------- 1. Test Bước 1 (mục 1.10) ----------
const step1 = [
  item("1.2a Sai mật khẩu → 401", "POST", "/auth/tokens", {
    body: { grantType: "password", email: "{{saEmail}}", password: "Wrong@2026" },
    tests: [status(401), code("INVALID_CREDENTIALS"), save("msgWrongCred", "pm.response.json().error.message")],
  }),
  item("1.2b Sai email → 401, cùng thông điệp", "POST", "/auth/tokens", {
    body: { grantType: "password", email: "khong.ton.tai@test.hust.edu.vn", password: "Wrong@2026" },
    tests: [
      status(401),
      code("INVALID_CREDENTIALS"),
      `pm.test("Cùng thông điệp với sai mật khẩu", () => pm.expect(pm.response.json().error.message).to.eql(pm.collectionVariables.get("msgWrongCred")));`,
    ],
  }),
  item("1.3 Thiếu password → 400 có details", "POST", "/auth/tokens", {
    body: { grantType: "password", email: "{{saEmail}}" },
    tests: [status(400), code("VALIDATION_ERROR"), hasDetail("REQUIRED")],
  }),
  item("1.3b grantType sai → 400", "POST", "/auth/tokens", {
    body: { grantType: "client_credentials", email: "{{saEmail}}", password: "{{saPassword}}" },
    tests: [status(400), code("VALIDATION_ERROR"), hasDetail("UNSUPPORTED")],
  }),
  item("1.4 GET /me không có Authorization → 401", "GET", "/me", {
    tests: [status(401), code("UNAUTHENTICATED")],
  }),
  item("1.5 GET /me token sửa 1 ký tự → 401", "GET", "/me", {
    token: "tamperedToken",
    pre: [
      `const t = pm.collectionVariables.get("tokenSA"); const i = t.length - 5;`,
      `pm.collectionVariables.set("tamperedToken", t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1));`,
    ],
    tests: [status(401), code("INVALID_TOKEN")],
  }),
  item("1.6 GET /me đúng token → 200, có permissions", "GET", "/me", {
    token: "tokenUM",
    tests: [
      status(200),
      noSecret,
      `pm.test("permissions là mảng đã sắp xếp, đúng ma trận user-manager", () => { const p = pm.response.json().permissions; pm.expect(p).to.eql([...p].sort()); pm.expect(p).to.eql(["permissions:read","roles:assign","roles:read","users:create","users:read","users:update"]); });`,
      `pm.test("roles là {id, code, name}", () => pm.expect(Object.keys(pm.response.json().roles[0]).sort()).to.eql(["code","id","name"]));`,
    ],
  }),
  item("1.7 Đăng nhập tài khoản bị khóa → 403", "POST", "/auth/tokens", {
    body: { grantType: "password", email: "{{lockedEmail}}", password: "{{lockedPassword}}" },
    tests: [status(403), code("ACCOUNT_LOCKED")],
  }),
];

// ---------- 2. Test cases bắt buộc T01–T24 ----------
const T = [
  item("T01 GET /users không token → 401", "GET", "/users", { tests: [status(401), code("UNAUTHENTICATED")] }),
  item("T02 GET /users member → 403", "GET", "/users", { token: "tokenMB", tests: [status(403), code("FORBIDDEN")] }),
  item("T03 GET /users?page=2&limit=3&sort=fullName (auditor) → 200, meta đúng", "GET", "/users?page=2&limit=3&sort=fullName", {
    token: "tokenAU",
    tests: [
      status(200),
      noSecret,
      `const b = pm.response.json();`,
      `pm.test("meta.page = 2, meta.limit = 3", () => { pm.expect(b.meta.page).to.eql(2); pm.expect(b.meta.limit).to.eql(3); });`,
      `pm.test("totalPages = ceil(totalItems/3)", () => pm.expect(b.meta.totalPages).to.eql(Math.max(1, Math.ceil(b.meta.totalItems / 3))));`,
      `pm.test("Tối đa 3 bản ghi", () => pm.expect(b.data.length).to.be.at.most(3));`,
      `pm.test("Sắp xếp tăng theo fullName", () => { const n = b.data.map(u => u.fullName); pm.expect(n).to.eql([...n].sort((x, y) => x < y ? -1 : x > y ? 1 : 0)); });`,
    ],
  }),
  item("T04 GET /users?q=nguyen&status=active (auditor) → chỉ bản ghi khớp", "GET", "/users?q=nguyen&status=active", {
    token: "tokenAU",
    tests: [
      status(200),
      `const b = pm.response.json();`,
      `pm.test("Có kết quả", () => pm.expect(b.data.length).to.be.above(0));`,
      `pm.test("Mọi bản ghi chứa 'nguyen' trong họ tên/email và đang active", () => b.data.forEach(u => { pm.expect((u.fullName + " " + u.email).toLowerCase()).to.include("nguyen"); pm.expect(u.status).to.eql("active"); }));`,
    ],
  }),
  item("T05 GET /users?limit=500 → 400", "GET", "/users?limit=500", {
    token: "tokenAU",
    tests: [status(400), code("INVALID_QUERY_PARAMETER"), hasDetail("OUT_OF_RANGE")],
  }),
  item("T06 POST /users hợp lệ (user-manager) → 201", "POST", "/users", {
    token: "tokenUM",
    pre: [
      save("newEmail", '"le.cuong." + Date.now() + "@test.hust.edu.vn"'),
      save("newPassword", '"Init@2026"'),
    ],
    body: { email: "{{newEmail}}", fullName: "Lê Văn Cường", phone: "+84901112233", password: "{{newPassword}}" },
    tests: [
      status(201),
      noSecret,
      `const b = pm.response.json();`,
      `pm.test("Có header Location trỏ tới user mới", () => pm.expect(pm.response.headers.get("Location")).to.eql("/api/v1/users/" + b.id));`,
      `pm.test("Mặc định vai trò member", () => pm.expect(b.roles.map(r => r.code)).to.eql(["member"]));`,
      `pm.test("status active, lastLoginAt null", () => { pm.expect(b.status).to.eql("active"); pm.expect(b.lastLoginAt).to.eql(null); });`,
      save("newUserId", "b.id"),
    ],
  }),
  item("T07 POST /users trùng email → 409", "POST", "/users", {
    token: "tokenUM",
    body: { email: "{{newEmail}}", fullName: "Trùng Email", password: "Init@2026" },
    tests: [status(409), code("EMAIL_ALREADY_EXISTS")],
  }),
  item("T08 POST /users mật khẩu 123 → 400 WEAK_PASSWORD", "POST", "/users", {
    token: "tokenUM",
    body: { email: "weak.pw@test.hust.edu.vn", fullName: "Mật Khẩu Yếu", password: "123" },
    tests: [status(400), code("VALIDATION_ERROR"), hasDetail("WEAK_PASSWORD")],
  }),
  item("T09 POST /users kèm roleIds super-admin (user-manager) → 403", "POST", "/users", {
    token: "tokenUM",
    body: { email: "escalate@test.hust.edu.vn", fullName: "Leo Thang", password: "Init@2026", roleIds: ["{{role_super_admin}}"] },
    tests: [status(403), code("PRIVILEGE_ESCALATION")],
  }),
  item("T10 PATCH /users/:id { phone } → 200, trường khác giữ nguyên", "PATCH", "/users/{{newUserId}}", {
    token: "tokenUM",
    body: { phone: "+84911222333" },
    tests: [
      status(200),
      `const b = pm.response.json();`,
      `pm.test("phone đã đổi", () => pm.expect(b.phone).to.eql("+84911222333"));`,
      `pm.test("fullName, email, status, roles giữ nguyên", () => { pm.expect(b.fullName).to.eql("Lê Văn Cường"); pm.expect(b.email).to.eql(pm.collectionVariables.get("newEmail")); pm.expect(b.status).to.eql("active"); pm.expect(b.roles.map(r => r.code)).to.eql(["member"]); });`,
    ],
  }),
  item("T11 PATCH /users/:id { roles } → 400 FIELD_NOT_ALLOWED", "PATCH", "/users/{{newUserId}}", {
    token: "tokenUM",
    body: { roles: ["{{role_super_admin}}"] },
    tests: [status(400), code("VALIDATION_ERROR"), hasDetail("FIELD_NOT_ALLOWED")],
  }),
  item("T12 PATCH chính mình { status: locked } → 403", "PATCH", "/users/{{umId}}", {
    token: "tokenUM",
    body: { status: "locked" },
    tests: [status(403), code("SELF_ACTION_FORBIDDEN")],
  }),
  item("T13a PUT /users/:id/roles/auditor lần 1 → 204", "PUT", "/users/{{newUserId}}/roles/{{role_auditor}}", {
    token: "tokenUM",
    tests: [status(204), emptyBody],
  }),
  item("T13b PUT /users/:id/roles/auditor lần 2 → 204", "PUT", "/users/{{newUserId}}/roles/{{role_auditor}}", {
    token: "tokenUM",
    tests: [status(204), emptyBody],
  }),
  item("T13c GET /users/:id/roles → auditor không bị trùng", "GET", "/users/{{newUserId}}/roles", {
    token: "tokenUM",
    tests: [
      status(200),
      `pm.test("auditor xuất hiện đúng 1 lần", () => pm.expect(pm.response.json().data.filter(r => r.code === "auditor").length).to.eql(1));`,
      `pm.test("meta.totalItems = data.length", () => pm.expect(pm.response.json().meta.totalItems).to.eql(pm.response.json().data.length));`,
    ],
  }),
  item("T14 PUT /users/:id/roles/super-admin (user-manager) → 403", "PUT", "/users/{{newUserId}}/roles/{{role_super_admin}}", {
    token: "tokenUM",
    tests: [status(403), code("PRIVILEGE_ESCALATION")],
  }),
  item("T15a [chuẩn bị] super-admin tạo A mang user-manager", "POST", "/users", {
    token: "tokenSA",
    pre: [save("aEmail", '"user.a." + Date.now() + "@test.hust.edu.vn"')],
    body: { email: "{{aEmail}}", fullName: "Người Dùng A", password: "UserA@2026", roleIds: ["{{role_user_manager}}"] },
    tests: [status(201), save("aId", "pm.response.json().id")],
  }),
  login("T15b [chuẩn bị] A đăng nhập", "aEmail", "aPassword", "tokenA"),
  item("T15c A gọi GET /users khi còn vai trò → 200", "GET", "/users", { token: "tokenA", tests: [status(200)] }),
  item("T15d super-admin gỡ user-manager của A → 204", "DELETE", "/users/{{aId}}/roles/{{role_user_manager}}", {
    token: "tokenSA",
    tests: [status(204), emptyBody],
  }),
  item("T15 A gọi GET /users bằng token CŨ → 403 ngay", "GET", "/users", {
    token: "tokenA",
    tests: [status(403), code("FORBIDDEN")],
  }),
  item("T16 DELETE /users/:id (user-manager) → 403", "DELETE", "/users/{{newUserId}}", {
    token: "tokenUM",
    tests: [status(403), code("FORBIDDEN")],
  }),
  item("T17a DELETE /users/:id (super-admin) → 204", "DELETE", "/users/{{newUserId}}", {
    token: "tokenSA",
    tests: [status(204), emptyBody],
  }),
  item("T17b GET user đã xóa → 404", "GET", "/users/{{newUserId}}", {
    token: "tokenSA",
    tests: [status(404), code("USER_NOT_FOUND")],
  }),
  item("T17c User đã xóa đăng nhập → 401", "POST", "/auth/tokens", {
    body: { grantType: "password", email: "{{newEmail}}", password: "{{newPassword}}" },
    tests: [status(401), code("INVALID_CREDENTIALS")],
  }),
  item("T18 GET /users/abc → 404 (không phải 500)", "GET", "/users/abc", {
    token: "tokenSA",
    tests: [status(404), code("USER_NOT_FOUND")],
  }),
  item("T19 POST /roles mã trùng → 409", "POST", "/roles", {
    token: "tokenSA",
    body: { code: "auditor", name: "Trùng mã", permissions: [] },
    tests: [status(409), code("ROLE_CODE_EXISTS")],
  }),
  item("T20 PUT /roles/<member>/permissions → 409", "PUT", "/roles/{{role_member}}/permissions", {
    token: "tokenSA",
    body: { permissions: ["users:read"] },
    tests: [status(409), code("SYSTEM_ROLE_PROTECTED")],
  }),
  item("T21 DELETE /roles/<role đang dùng> → 409", "DELETE", "/roles/{{role_tro_giang}}", {
    token: "tokenSA",
    tests: [status(409), code("ROLE_IN_USE")],
  }),
  item("T22 PUT /roles/:id/permissions có users:fly → 400", "PUT", "/roles/{{role_tro_giang}}/permissions", {
    token: "tokenSA",
    body: { permissions: ["users:read", "users:fly"] },
    tests: [status(400), code("PERMISSION_NOT_FOUND")],
  }),
  item("T23 Header tự đặt X-User-Role: admin (member) → vẫn 403", "GET", "/users", {
    token: "tokenMB",
    headers: [{ key: "X-User-Role", value: "admin" }],
    tests: [status(403), code("FORBIDDEN")],
  }),
  item("T24 POST /users JSON hỏng → 400", "POST", "/users", {
    token: "tokenUM",
    raw: '{ "email": "broken@test.hust.edu.vn", "fullName": ',
    tests: [status(400), code("MALFORMED_JSON")],
  }),
];

// ---------- 3. Kiểm thử bổ sung ----------
const extra = [
  item("B01 Endpoint không tồn tại → 404 JSON", "GET", "/khong-ton-tai", {
    token: "tokenSA",
    tests: [status(404), code("ENDPOINT_NOT_FOUND"), `pm.test("JSON", () => pm.response.to.be.json);`],
  }),
  item("B02 Khóa super-admin cuối cùng (user-manager) → 409", "PATCH", "/users/{{saId}}", {
    token: "tokenUM",
    body: { status: "locked" },
    tests: [status(409), code("LAST_SUPER_ADMIN")],
  }),
  item("B03 Super-admin tự xóa mình → 403", "DELETE", "/users/{{saId}}", {
    token: "tokenSA",
    tests: [status(403), code("SELF_ACTION_FORBIDDEN")],
  }),
  item("B04 Tự gỡ vai trò của mình → 403", "DELETE", "/users/{{saId}}/roles/{{role_super_admin}}", {
    token: "tokenSA",
    tests: [status(403), code("SELF_ACTION_FORBIDDEN")],
  }),
  item("B05 sort=password & q=a → 400, details từng tham số", "GET", "/users?sort=password&q=a", {
    token: "tokenAU",
    tests: [
      status(400),
      code("INVALID_QUERY_PARAMETER"),
      `pm.test("Có lỗi cho cả sort và q", () => { const f = pm.response.json().error.details.map(d => d.field); pm.expect(f).to.include("sort"); pm.expect(f).to.include("q"); });`,
    ],
  }),
  item("B06 q=((( không gây 500 (escape regex)", "GET", "/users?q=(((", {
    token: "tokenAU",
    tests: [status(200)],
  }),
  item("B07 Lọc roleId=tro-giang", "GET", "/users?roleId={{role_tro_giang}}", {
    token: "tokenAU",
    tests: [
      status(200),
      `pm.test("Mọi bản ghi mang tro-giang", () => { const d = pm.response.json().data; pm.expect(d.length).to.be.above(0); d.forEach(u => pm.expect(u.roles.map(r => r.code)).to.include("tro-giang")); });`,
    ],
  }),
  item("B08 roleId sai định dạng → 400", "GET", "/users?roleId=abc", {
    token: "tokenAU",
    tests: [status(400), code("INVALID_QUERY_PARAMETER")],
  }),
  item("B09 POST /users gửi status, isAdmin → 400 FIELD_NOT_ALLOWED", "POST", "/users", {
    token: "tokenUM",
    body: { email: "mass.assign@test.hust.edu.vn", fullName: "Gán Hàng Loạt", password: "Init@2026", status: "locked", isAdmin: true },
    tests: [status(400), code("VALIDATION_ERROR"), hasDetail("FIELD_NOT_ALLOWED")],
  }),
  item("B10 POST /users roleId không tồn tại → 400 ROLE_NOT_FOUND", "POST", "/users", {
    token: "tokenSA",
    body: { email: "no.role@test.hust.edu.vn", fullName: "Không Vai Trò", password: "Init@2026", roleIds: ["000000000000000000000000"] },
    tests: [status(400), code("ROLE_NOT_FOUND")],
  }),
  item("B11 POST /users email/phone sai định dạng → 400 details theo trường", "POST", "/users", {
    token: "tokenUM",
    body: { email: "khong-phai-email", fullName: "A", phone: "0912345678", password: "Init@2026" },
    tests: [
      status(400),
      code("VALIDATION_ERROR"),
      `pm.test("details có email, fullName, phone", () => { const f = pm.response.json().error.details.map(d => d.field); ["email","fullName","phone"].forEach(x => pm.expect(f).to.include(x)); });`,
    ],
  }),
  item("B12 Khóa A (super-admin) → 200", "PATCH", "/users/{{aId}}", {
    token: "tokenSA",
    body: { status: "locked" },
    tests: [status(200), `pm.test("status locked", () => pm.expect(pm.response.json().status).to.eql("locked"));`],
  }),
  item("B13 A đăng nhập khi bị khóa → 403", "POST", "/auth/tokens", {
    body: { grantType: "password", email: "{{aEmail}}", password: "{{aPassword}}" },
    tests: [status(403), code("ACCOUNT_LOCKED")],
  }),
  item("B14 Token cũ của A sau khi bị khóa → 401", "GET", "/me", {
    token: "tokenA",
    tests: [status(401), code("INVALID_TOKEN")],
  }),
  item("B15 Mở khóa A → 200", "PATCH", "/users/{{aId}}", {
    token: "tokenSA",
    body: { status: "active" },
    tests: [status(200), `pm.test("status active", () => pm.expect(pm.response.json().status).to.eql("active"));`],
  }),
  item("B16 Gỡ vai trò A vốn không có → 204 (idempotent)", "DELETE", "/users/{{aId}}/roles/{{role_auditor}}", {
    token: "tokenSA",
    tests: [status(204)],
  }),
  item("B17 POST /roles (user-manager) → 403", "POST", "/roles", {
    token: "tokenUM",
    body: { code: "khong-duoc", name: "Không được", permissions: [] },
    tests: [status(403), code("FORBIDDEN")],
  }),
  item("B18 POST /roles hợp lệ → 201 + Location", "POST", "/roles", {
    token: "tokenSA",
    pre: [save("customCode", '"kiem-thu-" + Date.now()')],
    body: { code: "{{customCode}}", name: "Kiểm thử", description: "Vai trò tạm cho kiểm thử", permissions: ["users:read"] },
    tests: [
      status(201),
      `const b = pm.response.json();`,
      `pm.test("Location đúng", () => pm.expect(pm.response.headers.get("Location")).to.eql("/api/v1/roles/" + b.id));`,
      `pm.test("isSystem false, userCount 0", () => { pm.expect(b.isSystem).to.eql(false); pm.expect(b.userCount).to.eql(0); });`,
      save("customRoleId", "b.id"),
    ],
  }),
  item("B19 POST /roles mã sai định dạng → 400", "POST", "/roles", {
    token: "tokenSA",
    body: { code: "Sai Ma", name: "Sai mã", permissions: [] },
    tests: [status(400), code("VALIDATION_ERROR")],
  }),
  item("B20 PATCH /roles/:id gửi code → 400 FIELD_NOT_ALLOWED", "PATCH", "/roles/{{customRoleId}}", {
    token: "tokenSA",
    body: { code: "doi-ma", permissions: [] },
    tests: [status(400), hasDetail("FIELD_NOT_ALLOWED")],
  }),
  item("B21 PATCH /roles/:id { name } → 200", "PATCH", "/roles/{{customRoleId}}", {
    token: "tokenSA",
    body: { name: "Kiểm thử (đã sửa)" },
    tests: [status(200), `pm.test("name đã đổi", () => pm.expect(pm.response.json().name).to.eql("Kiểm thử (đã sửa)"));`],
  }),
  item("B22 PUT /roles/:id/permissions → 200", "PUT", "/roles/{{customRoleId}}/permissions", {
    token: "tokenSA",
    body: { permissions: ["roles:read", "users:read", "users:read"] },
    tests: [
      status(200),
      `pm.test("Bộ quyền mới, không trùng", () => pm.expect(pm.response.json().permissions.sort()).to.eql(["roles:read","users:read"]));`,
    ],
  }),
  item("B23 GET /roles/:id/permissions → 200 dạng {data, meta}", "GET", "/roles/{{customRoleId}}/permissions", {
    token: "tokenAU",
    tests: [
      status(200),
      `pm.test("Mỗi phần tử có code/resource/action/description", () => pm.response.json().data.forEach(p => pm.expect(Object.keys(p).sort()).to.eql(["action","code","description","resource"])));`,
    ],
  }),
  item("B24 user-manager gán vai trò tùy chỉnh (đủ quyền) → 204", "PUT", "/users/{{aId}}/roles/{{customRoleId}}", {
    token: "tokenUM",
    tests: [status(204)],
  }),
  item("B25 GET /roles/:id → userCount = 1", "GET", "/roles/{{customRoleId}}", {
    token: "tokenSA",
    tests: [status(200), `pm.test("userCount = 1", () => pm.expect(pm.response.json().userCount).to.eql(1));`],
  }),
  item("B26 [Mở rộng] GET /roles/:id/users", "GET", "/roles/{{customRoleId}}/users", {
    token: "tokenSA",
    tests: [status(200), `pm.test("Có A", () => pm.expect(pm.response.json().data.map(u => u.id)).to.include(pm.collectionVariables.get("aId")));`],
  }),
  item("B27 [Mở rộng] GET /users/:id/permissions (quyền hiệu lực + nguồn)", "GET", "/users/{{aId}}/permissions", {
    token: "tokenSA",
    tests: [
      status(200),
      `pm.test("users:read do vai trò tùy chỉnh cấp", () => { const p = pm.response.json().data.find(x => x.code === "users:read"); pm.expect(p.grantedBy.map(r => r.id)).to.include(pm.collectionVariables.get("customRoleId")); });`,
    ],
  }),
  item("B28 Gỡ vai trò tùy chỉnh khỏi A → 204", "DELETE", "/users/{{aId}}/roles/{{customRoleId}}", {
    token: "tokenSA",
    tests: [status(204)],
  }),
  item("B29 DELETE /roles/:id → 204", "DELETE", "/roles/{{customRoleId}}", { token: "tokenSA", tests: [status(204), emptyBody] }),
  item("B30 GET vai trò đã xóa → 404", "GET", "/roles/{{customRoleId}}", {
    token: "tokenSA",
    tests: [status(404), code("ROLE_NOT_FOUND")],
  }),
  item("B31 DELETE vai trò hệ thống → 409", "DELETE", "/roles/{{role_member}}", {
    token: "tokenSA",
    tests: [status(409), code("SYSTEM_ROLE_PROTECTED")],
  }),
  item("B32 GET /permissions?resource=users (auditor) → 200", "GET", "/permissions?resource=users", {
    token: "tokenAU",
    tests: [
      status(200),
      `const d = pm.response.json().data;`,
      `pm.test("4 quyền users, sắp xếp theo code", () => { pm.expect(d.map(p => p.code)).to.eql(["users:create","users:delete","users:read","users:update"]); });`,
      `pm.test("Có ETag", () => pm.expect(pm.response.headers.get("ETag")).to.be.a("string"));`,
      save("permEtag", 'pm.response.headers.get("ETag")'),
    ],
  }),
  item("B33 [Mở rộng] GET /permissions với If-None-Match → 304 (tắt Settings → General → Send no-cache header)", "GET", "/permissions?resource=users", {
    token: "tokenAU",
    headers: [{ key: "If-None-Match", value: "{{permEtag}}" }],
    tests: [status(304)],
  }),
  item("B34 GET /permissions (member) → 403", "GET", "/permissions", { token: "tokenMB", tests: [status(403), code("FORBIDDEN")] }),
  item("B35 [Mở rộng] PATCH /me đổi họ tên, không được đổi email", "PATCH", "/me", {
    token: "tokenMB",
    body: { email: "hack@test.hust.edu.vn" },
    tests: [status(400), hasDetail("FIELD_NOT_ALLOWED")],
  }),
  item("B36 [Mở rộng] PUT /me/password sai mật khẩu hiện tại → 400", "PUT", "/me/password", {
    token: "tokenMB",
    body: { currentPassword: "Sai@2026", newPassword: "NewPass@2026" },
    tests: [status(400), code("VALIDATION_ERROR")],
  }),
  item("B37 [Mở rộng] Đăng nhập sai quá 5 lần → 429", "POST", "/auth/tokens", {
    pre: [
      `const email = "brute." + Date.now() + "@test.hust.edu.vn"; pm.collectionVariables.set("bruteEmail", email);`,
      `const send = (n) => { if (n === 0) return; pm.sendRequest({ url: pm.collectionVariables.get("baseUrl") + "/auth/tokens", method: "POST", header: { "Content-Type": "application/json" }, body: { mode: "raw", raw: JSON.stringify({ grantType: "password", email, password: "Sai@2026" }) } }, () => send(n - 1)); };`,
      `send(5);`,
    ],
    body: { grantType: "password", email: "{{bruteEmail}}", password: "Sai@2026" },
    tests: [status(429), code("TOO_MANY_REQUESTS"), `pm.test("Có Retry-After", () => pm.expect(pm.response.headers.get("Retry-After")).to.be.a("string"));`],
  }),
];

const collection = {
  info: {
    name: "IT4409 Ex3 – Fullstack RBAC (T01–T24)",
    description:
      "Chạy theo thứ tự (Run collection). Đổi biến baseUrl và các tài khoản trong tab Variables cho khớp dữ liệu seed.",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  auth: { type: "noauth" },
  variable: [
    ["baseUrl", "http://localhost:3001/api/v1"],
    ["saEmail", "admin@test.hust.edu.vn"],
    ["saPassword", "Admin@2026"],
    ["umEmail", "manager@test.hust.edu.vn"],
    ["umPassword", "Manager@2026"],
    ["auEmail", "auditor@test.hust.edu.vn"],
    ["auPassword", "Auditor@2026"],
    ["mbEmail", "an.nguyen@test.hust.edu.vn"],
    ["mbPassword", "Member@2026"],
    ["lockedEmail", "nguyen.locked@test.hust.edu.vn"],
    ["lockedPassword", "Locked@2026"],
    ["aPassword", "UserA@2026"],
  ].map(([key, value]) => ({ key, value })),
  item: [
    { name: "0. Chuẩn bị (đăng nhập 4 vai trò, lấy id)", item: setup },
    { name: "1. Test Bước 1 – Xác thực (mục 1.10)", item: step1 },
    { name: "2. Test cases bắt buộc T01–T24", item: T },
    { name: "3. Kiểm thử bổ sung và phần mở rộng", item: extra },
  ],
};

const out = path.join(__dirname, "..", "..", "postman", "RBAC.postman_collection.json");
fs.writeFileSync(out, JSON.stringify(collection, null, 2));
console.log(`Đã ghi ${out}: ${setup.length + step1.length + T.length + extra.length} request`);
