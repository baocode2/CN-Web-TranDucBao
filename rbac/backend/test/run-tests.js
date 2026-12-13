// Bộ kiểm thử tự động T01–T24 + bổ sung, gọi thẳng API bằng fetch.
// Chạy: npm test   (tự khởi động MongoDB in-memory + seed dữ liệu test)
// Hoặc kiểm thử server đang chạy: BASE_URL=http://localhost:3001/api/v1 node test/run-tests.js --external
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-only-for-local-testing-0123456789";
process.env.CORS_ORIGINS = process.env.CORS_ORIGINS || "http://127.0.0.1:5500";

const external = process.argv.includes("--external");
let BASE = process.env.BASE_URL || "http://localhost:3001/api/v1";

const results = [];
let current = null;
function check(cond, msg) {
  if (!cond) current.failures.push(msg);
}
async function test(id, name, fn) {
  current = { id, name, failures: [] };
  const t0 = Date.now();
  try {
    await fn();
  } catch (e) {
    current.failures.push("Exception: " + e.message);
  }
  current.ms = Date.now() - t0;
  results.push(current);
  const ok = current.failures.length === 0;
  console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(5)} ${name}${ok ? "" : "\n       -> " + current.failures.join("\n       -> ")}`);
}

async function call(method, path, { token, body, raw, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) {
    h["Content-Type"] = "application/json";
    payload = raw;
  } else if (body !== undefined) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
const expectStatus = (r, s) => check(r.status === s, `status ${r.status}, mong đợi ${s} (${r.text.slice(0, 160)})`);
const expectCode = (r, c) => check(r.json?.error?.code === c, `error.code ${r.json?.error?.code}, mong đợi ${c}`);
const expectIssue = (r, issue) =>
  check((r.json?.error?.details || []).some((d) => d.issue === issue), `details thiếu issue ${issue}`);
const noSecret = (r) =>
  check(!/passwordHash|"_id"|"__v"/.test(r.text), "response lộ passwordHash/_id/__v");

const ACC = {
  sa: ["admin@test.hust.edu.vn", "Admin@2026"],
  um: ["manager@test.hust.edu.vn", "Manager@2026"],
  au: ["auditor@test.hust.edu.vn", "Auditor@2026"],
  mb: ["an.nguyen@test.hust.edu.vn", "Member@2026"],
  locked: ["nguyen.locked@test.hust.edu.vn", "Locked@2026"],
};
const login = (email, password) => call("POST", "/auth/tokens", { body: { grantType: "password", email, password } });

async function main() {
  let stop = async () => {};
  if (!external) {
    const mongoose = require("mongoose");
    const { MongoMemoryServer } = require("mongodb-memory-server");
    const app = require("../server");
    const seed = require("../seed");
    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await seed(require("./test-data"));
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    BASE = `http://127.0.0.1:${server.address().port}/api/v1`;
    stop = async () => {
      server.close();
      await mongoose.disconnect();
      await mongo.stop();
    };
  }

  // ---------- Chuẩn bị ----------
  const tok = {};
  for (const k of ["sa", "um", "au", "mb"]) tok[k] = (await login(...ACC[k])).json.accessToken;
  const saId = (await call("GET", "/me", { token: tok.sa })).json.id;
  const umId = (await call("GET", "/me", { token: tok.um })).json.id;
  const roleId = {};
  for (const r of (await call("GET", "/roles?limit=100", { token: tok.sa })).json.data) roleId[r.code] = r.id;

  // ---------- Bước 1 (mục 1.10) ----------
  await test("1.1", "Đăng nhập đúng → 200, payload JWT chỉ có sub", async () => {
    const r = await login(...ACC.sa);
    expectStatus(r, 200);
    check(r.json.tokenType === "Bearer" && typeof r.json.accessToken === "string" && r.json.expiresIn === 3600, "body sai");
    const p = JSON.parse(Buffer.from(r.json.accessToken.split(".")[1], "base64url").toString());
    check(JSON.stringify(Object.keys(p).sort()) === '["exp","iat","sub"]', "payload có trường thừa: " + Object.keys(p));
    check(r.headers.get("cache-control") === "no-store", "thiếu Cache-Control: no-store");
  });
  let wrongMsg;
  await test("1.2", "Sai mật khẩu / sai email → 401, cùng thông điệp", async () => {
    const a = await login(ACC.sa[0], "Wrong@2026");
    const b = await login("khong.ton.tai@test.hust.edu.vn", "Wrong@2026");
    expectStatus(a, 401);
    expectStatus(b, 401);
    expectCode(a, "INVALID_CREDENTIALS");
    wrongMsg = a.json.error.message;
    check(a.json.error.message === b.json.error.message, "hai thông điệp khác nhau");
  });
  await test("1.3", "Thiếu password → 400 có details", async () => {
    const r = await call("POST", "/auth/tokens", { body: { grantType: "password", email: ACC.sa[0] } });
    expectStatus(r, 400);
    expectCode(r, "VALIDATION_ERROR");
    expectIssue(r, "REQUIRED");
  });
  await test("1.4", "GET /me không Authorization → 401 UNAUTHENTICATED", async () => {
    const r = await call("GET", "/me");
    expectStatus(r, 401);
    expectCode(r, "UNAUTHENTICATED");
  });
  await test("1.5", "GET /me token sửa 1 ký tự → 401 INVALID_TOKEN", async () => {
    const t = tok.sa;
    const i = t.length - 5;
    const r = await call("GET", "/me", { token: t.slice(0, i) + (t[i] === "A" ? "B" : "A") + t.slice(i + 1) });
    expectStatus(r, 401);
    expectCode(r, "INVALID_TOKEN");
  });
  await test("1.6", "GET /me đúng token → 200, có permissions, không passwordHash", async () => {
    const r = await call("GET", "/me", { token: tok.um });
    expectStatus(r, 200);
    noSecret(r);
    check(
      JSON.stringify(r.json.permissions) ===
        JSON.stringify(["permissions:read", "roles:assign", "roles:read", "users:create", "users:read", "users:update"]),
      "permissions sai: " + r.json.permissions
    );
  });
  await test("1.7", "Tài khoản bị khóa đăng nhập đúng mật khẩu → 403 ACCOUNT_LOCKED", async () => {
    const r = await login(...ACC.locked);
    expectStatus(r, 403);
    expectCode(r, "ACCOUNT_LOCKED");
    const w = await login(ACC.locked[0], "Sai@2026");
    expectStatus(w, 401); // sai mật khẩu vẫn chỉ là 401, không lộ trạng thái khóa
  });

  // ---------- T01–T24 ----------
  await test("T01", "GET /users không token → 401", async () => {
    const r = await call("GET", "/users");
    expectStatus(r, 401);
    expectCode(r, "UNAUTHENTICATED");
  });
  await test("T02", "GET /users member → 403", async () => {
    const r = await call("GET", "/users", { token: tok.mb });
    expectStatus(r, 403);
    expectCode(r, "FORBIDDEN");
  });
  await test("T03", "GET /users?page=2&limit=3&sort=fullName (auditor) → 200, meta đúng", async () => {
    const r = await call("GET", "/users?page=2&limit=3&sort=fullName", { token: tok.au });
    expectStatus(r, 200);
    noSecret(r);
    const { meta, data } = r.json;
    check(meta.page === 2 && meta.limit === 3, "meta.page/limit sai");
    check(meta.totalPages === Math.ceil(meta.totalItems / 3), "totalPages sai");
    check(data.length === 3, "trang 2 phải có 3 bản ghi");
    const all = (await call("GET", "/users?limit=100&sort=fullName", { token: tok.au })).json.data.map((u) => u.id);
    check(meta.totalItems === all.length, `totalItems ${meta.totalItems} khác số bản ghi thực ${all.length}`);
    check(JSON.stringify(data.map((u) => u.id)) === JSON.stringify(all.slice(3, 6)), "trang 2 không khớp bản ghi 4–6");
  });
  await test("T04", "GET /users?q=nguyen&status=active (auditor) → chỉ bản ghi khớp", async () => {
    const r = await call("GET", "/users?q=nguyen&status=active", { token: tok.au });
    expectStatus(r, 200);
    check(r.json.data.length === 2, `có ${r.json.data.length} kết quả, mong đợi 2 (An, Bình; không có người bị khóa)`);
    r.json.data.forEach((u) =>
      check((u.fullName + u.email).toLowerCase().includes("nguyen") && u.status === "active", "bản ghi không khớp: " + u.email)
    );
  });
  await test("T05", "GET /users?limit=500 → 400 INVALID_QUERY_PARAMETER", async () => {
    const r = await call("GET", "/users?limit=500", { token: tok.au });
    expectStatus(r, 400);
    expectCode(r, "INVALID_QUERY_PARAMETER");
  });
  const newEmail = `le.cuong.${Date.now()}@test.hust.edu.vn`;
  let newUserId;
  await test("T06", "POST /users hợp lệ (user-manager) → 201, Location, không passwordHash", async () => {
    const r = await call("POST", "/users", {
      token: tok.um,
      body: { email: "  " + newEmail.toUpperCase() + " ", fullName: "Lê Văn Cường", phone: "+84901112233", password: "Init@2026" },
    });
    expectStatus(r, 201);
    noSecret(r);
    newUserId = r.json.id;
    check(r.headers.get("location") === `/api/v1/users/${newUserId}`, "Location sai: " + r.headers.get("location"));
    check(r.json.email === newEmail, "email chưa được trim + chữ thường");
    check(JSON.stringify(r.json.roles.map((x) => x.code)) === '["member"]', "vai trò mặc định phải là member");
  });
  await test("T07", "POST /users trùng email → 409", async () => {
    const r = await call("POST", "/users", { token: tok.um, body: { email: newEmail, fullName: "Trùng", password: "Init@2026" } });
    expectStatus(r, 409);
    expectCode(r, "EMAIL_ALREADY_EXISTS");
  });
  await test("T08", "POST /users mật khẩu 123 → 400 WEAK_PASSWORD", async () => {
    const r = await call("POST", "/users", { token: tok.um, body: { email: "weak@test.hust.edu.vn", fullName: "Yếu", password: "123" } });
    expectStatus(r, 400);
    expectIssue(r, "WEAK_PASSWORD");
  });
  await test("T09", "POST /users roleIds [super-admin] (user-manager) → 403", async () => {
    const r = await call("POST", "/users", {
      token: tok.um,
      body: { email: "esc@test.hust.edu.vn", fullName: "Leo Thang", password: "Init@2026", roleIds: [roleId["super-admin"]] },
    });
    expectStatus(r, 403);
    expectCode(r, "PRIVILEGE_ESCALATION");
  });
  await test("T10", "PATCH { phone } → 200, các trường khác giữ nguyên", async () => {
    const r = await call("PATCH", `/users/${newUserId}`, { token: tok.um, body: { phone: "+84911222333" } });
    expectStatus(r, 200);
    check(r.json.phone === "+84911222333" && r.json.fullName === "Lê Văn Cường" && r.json.email === newEmail, "dữ liệu sai");
    check(r.json.roles.length === 1 && r.json.status === "active", "roles/status bị đổi");
  });
  await test("T11", "PATCH { roles } → 400 FIELD_NOT_ALLOWED", async () => {
    const r = await call("PATCH", `/users/${newUserId}`, { token: tok.um, body: { roles: [roleId["super-admin"]] } });
    expectStatus(r, 400);
    expectIssue(r, "FIELD_NOT_ALLOWED");
  });
  await test("T12", "PATCH chính mình { status: locked } → 403", async () => {
    const r = await call("PATCH", `/users/${umId}`, { token: tok.um, body: { status: "locked" } });
    expectStatus(r, 403);
    expectCode(r, "SELF_ACTION_FORBIDDEN");
  });
  await test("T13", "PUT /users/:id/roles/auditor 2 lần → 204, 204, không trùng", async () => {
    const a = await call("PUT", `/users/${newUserId}/roles/${roleId.auditor}`, { token: tok.um });
    const b = await call("PUT", `/users/${newUserId}/roles/${roleId.auditor}`, { token: tok.um });
    expectStatus(a, 204);
    expectStatus(b, 204);
    check(a.text === "" && b.text === "", "204 không được có body");
    const g = await call("GET", `/users/${newUserId}/roles`, { token: tok.um });
    check(g.json.data.filter((x) => x.code === "auditor").length === 1, "vai trò bị trùng");
    check(g.json.meta.totalItems === 2, "meta.totalItems sai");
  });
  await test("T14", "PUT /users/:id/roles/super-admin (user-manager) → 403", async () => {
    const r = await call("PUT", `/users/${newUserId}/roles/${roleId["super-admin"]}`, { token: tok.um });
    expectStatus(r, 403);
    expectCode(r, "PRIVILEGE_ESCALATION");
  });
  const aEmail = `user.a.${Date.now()}@test.hust.edu.vn`;
  let aId, tokA;
  await test("T15", "Gỡ user-manager của A → token cũ của A bị 403 ngay", async () => {
    const c = await call("POST", "/users", {
      token: tok.sa,
      body: { email: aEmail, fullName: "Người Dùng A", password: "UserA@2026", roleIds: [roleId["user-manager"]] },
    });
    aId = c.json.id;
    tokA = (await login(aEmail, "UserA@2026")).json.accessToken;
    expectStatus(await call("GET", "/users", { token: tokA }), 200);
    expectStatus(await call("DELETE", `/users/${aId}/roles/${roleId["user-manager"]}`, { token: tok.sa }), 204);
    const r = await call("GET", "/users", { token: tokA });
    expectStatus(r, 403);
    expectCode(r, "FORBIDDEN");
  });
  await test("T16", "DELETE /users/:id (user-manager) → 403", async () => {
    const r = await call("DELETE", `/users/${newUserId}`, { token: tok.um });
    expectStatus(r, 403);
    expectCode(r, "FORBIDDEN");
  });
  await test("T17", "DELETE /users/:id (super-admin) → 204; GET → 404; đăng nhập → 401", async () => {
    const d = await call("DELETE", `/users/${newUserId}`, { token: tok.sa });
    expectStatus(d, 204);
    check(d.text === "", "204 có body");
    const g = await call("GET", `/users/${newUserId}`, { token: tok.sa });
    expectStatus(g, 404);
    expectCode(g, "USER_NOT_FOUND");
    expectStatus(await login(newEmail, "Init@2026"), 401);
    const dup = await call("POST", "/users", { token: tok.sa, body: { email: newEmail, fullName: "Tái dùng", password: "Init@2026" } });
    expectStatus(dup, 409); // BR-01: email duy nhất kể cả đã xóa mềm
    const list = await call("GET", "/users?limit=100", { token: tok.sa });
    check(!list.json.data.some((u) => u.id === newUserId), "danh sách vẫn còn người dùng đã xóa");
  });
  await test("T18", "GET /users/abc → 404 USER_NOT_FOUND", async () => {
    const r = await call("GET", "/users/abc", { token: tok.sa });
    expectStatus(r, 404);
    expectCode(r, "USER_NOT_FOUND");
  });
  await test("T19", "POST /roles mã trùng → 409", async () => {
    const r = await call("POST", "/roles", { token: tok.sa, body: { code: "auditor", name: "Trùng mã", permissions: [] } });
    expectStatus(r, 409);
    expectCode(r, "ROLE_CODE_EXISTS");
  });
  await test("T20", "PUT /roles/<member>/permissions → 409", async () => {
    const r = await call("PUT", `/roles/${roleId.member}/permissions`, { token: tok.sa, body: { permissions: ["users:read"] } });
    expectStatus(r, 409);
    expectCode(r, "SYSTEM_ROLE_PROTECTED");
  });
  await test("T21", "DELETE /roles/<đang dùng> → 409", async () => {
    const r = await call("DELETE", `/roles/${roleId["tro-giang"]}`, { token: tok.sa });
    expectStatus(r, 409);
    expectCode(r, "ROLE_IN_USE");
  });
  await test("T22", "PUT /roles/:id/permissions có users:fly → 400", async () => {
    const r = await call("PUT", `/roles/${roleId["tro-giang"]}/permissions`, {
      token: tok.sa,
      body: { permissions: ["users:read", "users:fly"] },
    });
    expectStatus(r, 400);
    expectCode(r, "PERMISSION_NOT_FOUND");
  });
  await test("T23", "Header X-User-Role: admin với token member → vẫn 403", async () => {
    const r = await call("GET", "/users", { token: tok.mb, headers: { "X-User-Role": "admin" } });
    expectStatus(r, 403);
    expectCode(r, "FORBIDDEN");
  });
  await test("T24", "POST /users JSON hỏng → 400 MALFORMED_JSON", async () => {
    const r = await call("POST", "/users", { token: tok.um, raw: '{ "email": "x@y.z", "fullName": ' });
    expectStatus(r, 400);
    expectCode(r, "MALFORMED_JSON");
  });

  // ---------- Bổ sung ----------
  await test("B01", "Endpoint không tồn tại → 404 JSON", async () => {
    const r = await call("GET", "/khong-ton-tai", { token: tok.sa });
    expectStatus(r, 404);
    expectCode(r, "ENDPOINT_NOT_FOUND");
  });
  await test("B02", "Khóa super-admin cuối cùng → 409 LAST_SUPER_ADMIN", async () => {
    const r = await call("PATCH", `/users/${saId}`, { token: tok.um, body: { status: "locked" } });
    expectStatus(r, 409);
    expectCode(r, "LAST_SUPER_ADMIN");
  });
  await test("B03", "Super-admin tự xóa / tự gỡ vai trò → 403", async () => {
    const a = await call("DELETE", `/users/${saId}`, { token: tok.sa });
    const b = await call("DELETE", `/users/${saId}/roles/${roleId["super-admin"]}`, { token: tok.sa });
    expectStatus(a, 403);
    expectStatus(b, 403);
    expectCode(a, "SELF_ACTION_FORBIDDEN");
    expectCode(b, "SELF_ACTION_FORBIDDEN");
  });
  await test("B04", "Xóa super-admin KHÔNG phải cuối cùng → 204; token cũ của người đó → 401", async () => {
    const c = await call("POST", "/users", {
      token: tok.sa,
      body: { email: `sa2.${Date.now()}@test.hust.edu.vn`, fullName: "Super Hai", password: "Super@2026", roleIds: [roleId["super-admin"]] },
    });
    expectStatus(c, 201);
    const tokB = (await login(c.json.email, "Super@2026")).json.accessToken;
    expectStatus(await call("GET", "/me", { token: tokB }), 200);
    expectStatus(await call("DELETE", `/users/${c.json.id}`, { token: tok.sa }), 204);
    expectStatus(await call("GET", "/me", { token: tokB }), 401);
  });
  await test("B05", "sort=password&q=a → 400, details cho từng tham số", async () => {
    const r = await call("GET", "/users?sort=password&q=a", { token: tok.au });
    expectStatus(r, 400);
    const f = r.json.error.details.map((d) => d.field);
    check(f.includes("sort") && f.includes("q"), "thiếu details: " + f);
  });
  await test("B06", "q=((( và q=.* không gây 500 (escape regex)", async () => {
    expectStatus(await call("GET", "/users?q=(((", { token: tok.au }), 200);
    const r = await call("GET", "/users?q=.*", { token: tok.au });
    expectStatus(r, 200);
    check(r.json.data.length === 0, "q=.* phải tìm chuỗi '.*' theo nghĩa đen");
  });
  await test("B07", "Lọc roleId=tro-giang; roleId sai → 400", async () => {
    const r = await call("GET", `/users?roleId=${roleId["tro-giang"]}`, { token: tok.au });
    expectStatus(r, 200);
    check(r.json.data.length === 1 && r.json.data[0].roles.some((x) => x.code === "tro-giang"), "lọc sai");
    expectStatus(await call("GET", "/users?roleId=abc", { token: tok.au }), 400);
    expectStatus(await call("GET", "/users?status=deleted", { token: tok.au }), 400);
    expectStatus(await call("GET", "/users?page=0", { token: tok.au }), 400);
  });
  await test("B08", "POST /users gửi status, isAdmin → 400 FIELD_NOT_ALLOWED", async () => {
    const r = await call("POST", "/users", {
      token: tok.um,
      body: { email: "mass@test.hust.edu.vn", fullName: "Gán", password: "Init@2026", status: "locked", isAdmin: true },
    });
    expectStatus(r, 400);
    expectIssue(r, "FIELD_NOT_ALLOWED");
  });
  await test("B09", "POST /users roleId không tồn tại → 400 ROLE_NOT_FOUND", async () => {
    const r = await call("POST", "/users", {
      token: tok.sa,
      body: { email: "norole@test.hust.edu.vn", fullName: "Không", password: "Init@2026", roleIds: ["000000000000000000000000"] },
    });
    expectStatus(r, 400);
    expectCode(r, "ROLE_NOT_FOUND");
  });
  await test("B10", "POST /users nhiều trường sai → 400, details theo từng trường", async () => {
    const r = await call("POST", "/users", {
      token: tok.um,
      body: { email: "khong-phai-email", fullName: "A", phone: "0912345678", password: "Init@2026" },
    });
    expectStatus(r, 400);
    const f = r.json.error.details.map((d) => d.field);
    check(["email", "fullName", "phone"].every((x) => f.includes(x)), "details thiếu: " + f);
  });
  await test("B11", "Khóa A → A không đăng nhập được (403), token cũ 401; mở khóa → đăng nhập lại được", async () => {
    expectStatus(await call("PATCH", `/users/${aId}`, { token: tok.sa, body: { status: "locked" } }), 200);
    const l = await login(aEmail, "UserA@2026");
    expectStatus(l, 403);
    expectCode(l, "ACCOUNT_LOCKED");
    const m = await call("GET", "/me", { token: tokA });
    expectStatus(m, 401);
    expectStatus(await call("PATCH", `/users/${aId}`, { token: tok.sa, body: { status: "active" } }), 200);
    expectStatus(await login(aEmail, "UserA@2026"), 200);
  });
  await test("B12", "Gỡ vai trò A vốn không có → 204 (idempotent)", async () => {
    expectStatus(await call("DELETE", `/users/${aId}/roles/${roleId.auditor}`, { token: tok.sa }), 204);
  });
  await test("B13", "user-manager gỡ super-admin của người khác → 403 PRIVILEGE_ESCALATION", async () => {
    const r = await call("DELETE", `/users/${saId}/roles/${roleId["super-admin"]}`, { token: tok.um });
    expectStatus(r, 403);
    expectCode(r, "PRIVILEGE_ESCALATION");
  });
  let customId;
  await test("B14", "CRUD vai trò tùy chỉnh (POST 201, PATCH, PUT permissions, DELETE)", async () => {
    expectStatus(await call("POST", "/roles", { token: tok.um, body: { code: "khong-duoc", name: "Không", permissions: [] } }), 403);
    const bad = await call("POST", "/roles", { token: tok.sa, body: { code: "Sai Ma", name: "S", permissions: [] } });
    expectStatus(bad, 400);
    const sys = await call("POST", "/roles", { token: tok.sa, body: { code: "co-isSystem", name: "Hệ thống giả", isSystem: true } });
    expectStatus(sys, 400);
    const c = await call("POST", "/roles", {
      token: tok.sa,
      body: { code: "kiem-thu", name: "Kiểm thử", description: "Tạm", permissions: ["users:read"] },
    });
    expectStatus(c, 201);
    customId = c.json.id;
    check(c.headers.get("location") === `/api/v1/roles/${customId}`, "Location sai");
    check(c.json.isSystem === false && c.json.userCount === 0, "isSystem/userCount sai");
    const p1 = await call("PATCH", `/roles/${customId}`, { token: tok.sa, body: { code: "doi-ma" } });
    expectStatus(p1, 400);
    expectIssue(p1, "FIELD_NOT_ALLOWED");
    const p2 = await call("PATCH", `/roles/${customId}`, { token: tok.sa, body: { name: "Kiểm thử 2" } });
    expectStatus(p2, 200);
    check(p2.json.name === "Kiểm thử 2" && p2.json.code === "kiem-thu", "PATCH sai");
    const pp = await call("PUT", `/roles/${customId}/permissions`, {
      token: tok.sa,
      body: { permissions: ["users:read", "roles:read", "users:read"] },
    });
    expectStatus(pp, 200);
    check(JSON.stringify(pp.json.permissions.sort()) === '["roles:read","users:read"]', "bộ quyền sai");
    const gp = await call("GET", `/roles/${customId}/permissions`, { token: tok.au });
    expectStatus(gp, 200);
    check(gp.json.data[0].resource === "roles" && gp.json.meta.totalItems === 2, "GET permissions sai thứ tự/meta");
  });
  await test("B15", "Chống leo thang khi sửa bộ quyền: user-manager không có roles:update; gán vai trò tùy chỉnh", async () => {
    expectStatus(await call("PUT", `/roles/${customId}/permissions`, { token: tok.um, body: { permissions: [] } }), 403);
    expectStatus(await call("PUT", `/users/${aId}/roles/${customId}`, { token: tok.um }), 204);
    const g = await call("GET", `/roles/${customId}`, { token: tok.sa });
    check(g.json.userCount === 1, "userCount phải = 1");
    const del = await call("DELETE", `/roles/${customId}`, { token: tok.sa });
    expectStatus(del, 409);
    expectCode(del, "ROLE_IN_USE");
  });
  await test("B16", "[Mở rộng] GET /roles/:id/users, GET /users/:id/permissions", async () => {
    const ru = await call("GET", `/roles/${customId}/users`, { token: tok.sa });
    expectStatus(ru, 200);
    check(ru.json.data.map((u) => u.id).includes(aId), "thiếu A");
    const up = await call("GET", `/users/${aId}/permissions`, { token: tok.sa });
    expectStatus(up, 200);
    const p = up.json.data.find((x) => x.code === "users:read");
    check(p && p.grantedBy.some((r) => r.id === customId), "nguồn gốc quyền sai");
  });
  await test("B17", "Gỡ vai trò rồi xóa vai trò tùy chỉnh → 204, GET → 404; xóa vai trò hệ thống → 409", async () => {
    expectStatus(await call("DELETE", `/users/${aId}/roles/${customId}`, { token: tok.sa }), 204);
    expectStatus(await call("DELETE", `/roles/${customId}`, { token: tok.sa }), 204);
    const g = await call("GET", `/roles/${customId}`, { token: tok.sa });
    expectStatus(g, 404);
    expectCode(g, "ROLE_NOT_FOUND");
    const s = await call("DELETE", `/roles/${roleId.member}`, { token: tok.sa });
    expectStatus(s, 409);
    expectCode(s, "SYSTEM_ROLE_PROTECTED");
  });
  await test("B18", "GET /roles: sort, q, userCount; sort sai → 400", async () => {
    const r = await call("GET", "/roles?sort=code&limit=100", { token: tok.au });
    expectStatus(r, 200);
    const codes = r.json.data.map((x) => x.code);
    check(JSON.stringify(codes) === JSON.stringify([...codes].sort()), "chưa sắp xếp theo code");
    check(r.json.data.find((x) => x.code === "member").userCount === 6, "userCount member sai");
    const q = await call("GET", "/roles?q=audit", { token: tok.au });
    check(q.json.data.length === 1 && q.json.data[0].code === "auditor", "tìm kiếm vai trò sai");
    expectStatus(await call("GET", "/roles?sort=permissions", { token: tok.au }), 400);
  });
  await test("B19", "GET /permissions?resource=users, ETag → 304; member → 403", async () => {
    const r = await call("GET", "/permissions?resource=users", { token: tok.au });
    expectStatus(r, 200);
    check(
      JSON.stringify(r.json.data.map((p) => p.code)) === '["users:create","users:delete","users:read","users:update"]',
      "sai thứ tự hoặc thiếu quyền"
    );
    const all = await call("GET", "/permissions", { token: tok.au });
    check(all.json.meta.totalItems === 10 && all.json.data[0].resource === "permissions", "danh mục đầy đủ sai");
    const etag = r.headers.get("etag");
    check(!!etag, "thiếu ETag");
    // Dùng http thuần: fetch() tự thêm "Cache-Control: no-cache" khi có If-None-Match nên server không được phép trả 304
    const status304 = await new Promise((resolve, reject) => {
      require("http")
        .get(BASE + "/permissions?resource=users", { headers: { Authorization: `Bearer ${tok.au}`, "If-None-Match": etag } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        })
        .on("error", reject);
    });
    check(status304 === 304, `If-None-Match trả ${status304}, mong đợi 304`);
    expectStatus(await call("GET", "/permissions", { token: tok.mb }), 403);
  });
  await test("B20", "[Mở rộng] PATCH /me, PUT /me/password", async () => {
    const e = await call("PATCH", "/me", { token: tok.mb, body: { email: "hack@test.hust.edu.vn" } });
    expectStatus(e, 400);
    const ok = await call("PATCH", "/me", { token: tok.mb, body: { fullName: "  Nguyễn Văn An  ", phone: "" } });
    expectStatus(ok, 200);
    check(ok.json.fullName === "Nguyễn Văn An" && ok.json.phone === null, "PATCH /me không trim / không đổi phone rỗng → null");
    expectStatus(await call("PUT", "/me/password", { token: tok.mb, body: { currentPassword: "Sai@2026", newPassword: "New@20266" } }), 400);
    expectStatus(await call("PUT", "/me/password", { token: tok.mb, body: { currentPassword: ACC.mb[1], newPassword: "yeu" } }), 400);
    expectStatus(await call("PUT", "/me/password", { token: tok.mb, body: { currentPassword: ACC.mb[1], newPassword: "Moi@20266" } }), 204);
    expectStatus(await login(ACC.mb[0], "Moi@20266"), 200);
  });
  await test("B21", "[Mở rộng] Đăng nhập sai quá 5 lần → 429 + Retry-After", async () => {
    const email = `brute.${Date.now()}@test.hust.edu.vn`;
    for (let i = 0; i < 5; i++) expectStatus(await login(email, "Sai@2026"), 401);
    const r = await login(email, "Sai@2026");
    expectStatus(r, 429);
    expectCode(r, "TOO_MANY_REQUESTS");
    check(!!r.headers.get("retry-after"), "thiếu Retry-After");
  });
  await test("B22", "Body không phải object / quá lớn", async () => {
    expectStatus(await call("POST", "/users", { token: tok.um, raw: "[1,2]" }), 400);
    expectStatus(await call("PATCH", `/users/${aId}`, { token: tok.um, raw: '"chuoi"' }), 400);
    const big = await call("POST", "/users", { token: tok.um, body: { fullName: "x".repeat(200 * 1024) } });
    expectStatus(big, 413);
  });
  await test("B23", "CORS: origin trong danh sách được phép, origin lạ không có header", async () => {
    const ok = await fetch(BASE + "/users", {
      method: "OPTIONS",
      headers: { Origin: "http://127.0.0.1:5500", "Access-Control-Request-Method": "PATCH", "Access-Control-Request-Headers": "authorization,content-type" },
    });
    check(ok.status === 204 && ok.headers.get("access-control-allow-origin") === "http://127.0.0.1:5500", "preflight sai");
    check((ok.headers.get("access-control-allow-methods") || "").includes("PATCH"), "thiếu PATCH");
    const bad = await fetch(BASE + "/users", { method: "OPTIONS", headers: { Origin: "http://evil.example", "Access-Control-Request-Method": "GET" } });
    check(!bad.headers.get("access-control-allow-origin"), "origin lạ vẫn được CORS cho phép");
    const exp = await fetch(BASE + "/me", { headers: { Origin: "http://127.0.0.1:5500" } });
    check((exp.headers.get("access-control-expose-headers") || "").includes("Location"), "chưa expose Location");
  });
  await test("B24", "Token alg=none / sub sai / hết hạn → 401", async () => {
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const none = `${enc({ alg: "none", typ: "JWT" })}.${enc({ sub: saId })}.`;
    expectStatus(await call("GET", "/me", { token: none }), 401);
    const jwt = require("jsonwebtoken");
    const expired = jwt.sign({ sub: saId, exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET);
    if (!external) {
      const r = await call("GET", "/me", { token: expired });
      expectStatus(r, 401);
      expectCode(r, "TOKEN_EXPIRED");
      const badSub = jwt.sign({ sub: { $ne: null } }, process.env.JWT_SECRET);
      expectStatus(await call("GET", "/me", { token: badSub }), 401);
    }
  });

  await stop();
  const failed = results.filter((r) => r.failures.length);
  console.log(`\n${results.length - failed.length}/${results.length} test PASS`);
  require("fs").writeFileSync(
    require("path").join(__dirname, "last-results.json"),
    JSON.stringify(results.map(({ id, name, failures, ms }) => ({ id, name, pass: failures.length === 0, failures, ms })), null, 2)
  );
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
