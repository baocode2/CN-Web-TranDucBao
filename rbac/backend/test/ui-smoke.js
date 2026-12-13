// Kiểm thử giao diện: chạy frontend/index.html trong jsdom (DOM giả lập, không mở trình duyệt thật).
// Cần backend test đang chạy ở :3001 với dữ liệu test:
//   node test/test-server.js      (cửa sổ 1)
//   node test/ui-smoke.js         (cửa sổ 2)
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs");
const path = require("path");
const HTML_PATH = process.argv[2] || path.join(__dirname, "..", "..", "frontend", "index.html");
const html = fs.readFileSync(HTML_PATH, "utf8");

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log("  PASS", msg); } else { fail++; console.log("  FAIL", msg); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 15000, label = "") {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const v = fn(); if (v) return v; } catch {}
    await sleep(50);
  }
  throw new Error("timeout waiting " + label);
}

async function open() {
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented: window.scrollTo/.test(e.message)) console.log("   [jsdomError]", e.message); });
  vc.on("error", (...a) => console.log("   [console.error]", ...a));
  const dom = new JSDOM(html, {
    url: "http://127.0.0.1:5500/rbac/frontend/",
    runScripts: "dangerously",
    resources: "usable",
    pretendToBeVisual: true,
    virtualConsole: vc,
  });
  dom.window.confirm = () => true;
  await waitFor(() => dom.window.document.querySelector("form.login"), 60000, "login form");
  return dom;
}

function helpers(dom) {
  const w = dom.window, d = w.document;
  const setVal = (el, v) => {
    const proto = el.tagName === "SELECT" ? w.HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new w.Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  };
  const click = (el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  const btns = (text, root = d) => [...root.querySelectorAll("button")].filter((b) => b.textContent.trim() === text);
  const tbtns = (text) => { const t = d.querySelector("table"); return t ? btns(text, t) : []; };
  const tabs = () => [...d.querySelectorAll(".tabs button")].map((b) => b.textContent.trim());
  const rows = () => [...d.querySelectorAll("tbody tr")];
  const toast = () => d.querySelector(".toast")?.textContent || "";
  const modal = () => d.querySelector(".modal-content");
  const fieldInput = (label, root = modal()) => {
    const f = [...root.querySelectorAll(".field")].find((x) => x.querySelector("label")?.textContent.startsWith(label));
    return f && f.querySelector("input, textarea");
  };
  const fieldError = (label, root = modal()) => {
    const f = [...root.querySelectorAll(".field")].find((x) => x.querySelector("label")?.textContent.startsWith(label));
    return f?.querySelector(".error")?.textContent || "";
  };
  return { w, d, setVal, click, btns, tbtns, tabs, rows, toast, modal, fieldInput, fieldError };
}

async function login(dom, email, password) {
  const h = helpers(dom);
  h.setVal(h.d.querySelector("#email"), email);
  h.setVal(h.d.querySelector("#password"), password);
  h.click(h.btns("Đăng nhập")[0]);
  return h;
}

(async () => {
  const ACC = {
    sa: ["admin@test.hust.edu.vn", "Admin@2026"],
    um: ["manager@test.hust.edu.vn", "Manager@2026"],
    au: ["auditor@test.hust.edu.vn", "Auditor@2026"],
    mb: ["an.nguyen@test.hust.edu.vn", "Member@2026"],
  };

  console.log("== Đăng nhập lỗi ==");
  {
    const dom = await open();
    const h = await login(dom, ACC.sa[0], "Sai@2026");
    const err = await waitFor(() => h.d.querySelector(".login .error")?.textContent, 10000, "login error");
    ok(err === "Email hoặc mật khẩu không đúng.", "Sai mật khẩu hiện thông điệp server: " + err);
    const h2 = await login(dom, "", "");
    ok(h2.d.querySelector(".login .error")?.textContent.includes("Vui lòng nhập"), "Bỏ trống → báo lỗi phía client");
    const h3 = await login(dom, "nguyen.locked@test.hust.edu.vn", "Locked@2026");
    await waitFor(() => h3.d.querySelector(".login .error")?.textContent.includes("khóa"), 10000, "locked msg");
    ok(true, "Tài khoản bị khóa hiện thông điệp 403 của server");
    dom.window.close();
  }

  console.log("== Hiển thị theo quyền (4 vai trò) ==");
  const expectTabs = {
    sa: ["Người dùng", "Vai trò", "Hồ sơ của tôi", "Nhật ký"],
    um: ["Người dùng", "Vai trò", "Hồ sơ của tôi", "Nhật ký"],
    au: ["Người dùng", "Vai trò", "Hồ sơ của tôi", "Nhật ký"],
    mb: ["Hồ sơ của tôi", "Nhật ký"],
  };
  const expectBtns = {
    sa: { add: true, edit: true, assign: true, lock: true, del: true },
    um: { add: true, edit: true, assign: true, lock: true, del: false },
    au: { add: false, edit: false, assign: false, lock: false, del: false },
  };
  for (const k of ["sa", "um", "au", "mb"]) {
    const dom = await open();
    const h = await login(dom, ...ACC[k]);
    await waitFor(() => h.d.querySelector(".header"), 10000, "header");
    ok(JSON.stringify(h.tabs()) === JSON.stringify(expectTabs[k]), `${k}: tabs = ${h.tabs().join(", ")}`);
    if (k === "mb") {
      ok(h.d.body.textContent.includes("Không có quyền quản trị"), "member: hồ sơ hiện 'Không có quyền quản trị'");
    } else {
      await waitFor(() => h.rows().length >= 5 && !h.rows()[0].textContent.includes("Đang tải"), 10000, "rows");
      const e = expectBtns[k];
      ok(!!h.btns("+ Thêm người dùng").length === e.add, `${k}: nút + Thêm người dùng = ${e.add}`);
      ok(!!h.tbtns("Sửa").length === e.edit, `${k}: nút Sửa = ${e.edit}`);
      ok(!!h.tbtns("Vai trò").length === e.assign, `${k}: nút Vai trò = ${e.assign}`);
      ok(!!h.tbtns("Khóa").length === e.lock, `${k}: nút Khóa = ${e.lock}`);
      ok(!!h.tbtns("Xóa").length === e.del, `${k}: nút Xóa = ${e.del}`);
      ok(h.d.querySelectorAll(".toolbar select").length === 2, `${k}: có bộ lọc trạng thái + vai trò`);
      const self = h.rows().find((r) => r.textContent.includes("(bạn)"));
      if (self) {
        const lock = [...self.querySelectorAll("button")].find((b) => b.textContent === "Khóa");
        if (lock) ok(lock.disabled, `${k}: nút Khóa ở dòng (bạn) bị disabled`);
      }
      // Tab Vai trò
      h.click(h.btns("Vai trò", h.d.querySelector(".tabs"))[0]);
      await waitFor(() => h.d.querySelector("th")?.textContent === "Mã" && h.rows().length >= 5, 10000, "roles");
      ok(!!h.btns("+ Thêm vai trò").length === (k === "sa"), `${k}: nút + Thêm vai trò = ${k === "sa"}`);
      ok(!!h.tbtns("Sửa").length === (k === "sa"), `${k}: nút Sửa vai trò = ${k === "sa"}`);
      const delBtns = h.tbtns("Xóa");
      ok(delBtns.length === (k === "sa" ? 1 : 0), `${k}: nút Xóa vai trò chỉ ở vai trò tùy chỉnh (${delBtns.length})`);
    }
    dom.window.close();
  }

  console.log("== user-manager: modal gán vai trò chặn vượt quyền ==");
  {
    const dom = await open();
    const h = await login(dom, ...ACC.um);
    await waitFor(() => h.tbtns("Vai trò").length, 10000, "assign btn");
    const row = h.rows().find((r) => r.textContent.includes("Hoàng Văn Cường"));
    h.click([...row.querySelectorAll("button")].find((b) => b.textContent === "Vai trò"));
    await waitFor(() => h.modal(), 5000, "modal");
    const labels = [...h.modal().querySelectorAll("label.check")];
    const sa = labels.find((l) => l.textContent.includes("super-admin"));
    ok(sa.querySelector("input").disabled && sa.textContent.includes("vượt quyền"), "super-admin disabled kèm 'vượt quyền của bạn'");
    const au = labels.find((l) => l.textContent.includes("(auditor"));
    ok(!au.querySelector("input").disabled, "auditor được phép gán");
    h.click(h.btns("Hủy", h.modal())[0]);
    // tự mở cho chính mình: không bỏ chọn được vai trò đang có
    h.setVal(h.d.querySelector(".toolbar input"), "manager@");
    const selfRow = await waitFor(() => h.rows().length === 1 && h.rows().find((r) => r.textContent.includes("(bạn)")), 5000, "self row");
    h.click([...selfRow.querySelectorAll("button")].find((b) => b.textContent === "Vai trò"));
    await waitFor(() => h.modal(), 5000, "modal self");
    const um = [...h.modal().querySelectorAll("label.check")].find((l) => l.textContent.includes("user-manager"));
    ok(um.querySelector("input").checked && um.querySelector("input").disabled && um.textContent.includes("không thể tự gỡ"), "Modal của chính mình: vai trò đang có bị khóa (BR-03)");
    dom.window.close();
  }

  console.log("== super-admin: luồng CRUD ==");
  {
    const U = "ui" + Date.now();
    const dom = await open();
    const h = await login(dom, ...ACC.sa);
    await waitFor(() => h.btns("+ Thêm người dùng").length && h.rows().length >= 5, 10000, "users");
    const total0 = Number(h.d.querySelector(".pagination").textContent.match(/Tổng (\d+)/)[1]);

    // Thêm – validation client
    h.click(h.btns("+ Thêm người dùng")[0]);
    await waitFor(() => h.modal(), 5000, "modal");
    h.setVal(h.fieldInput("Email"), "khong-hop-le");
    h.setVal(h.fieldInput("Họ tên"), "A");
    h.setVal(h.fieldInput("Số điện thoại"), "0912");
    h.setVal(h.fieldInput("Mật khẩu"), "123");
    h.click(h.btns("Lưu", h.modal())[0]);
    await waitFor(() => h.fieldError("Email"), 3000, "client errors");
    ok(h.fieldError("Email") && h.fieldError("Họ tên") && h.fieldError("Số điện thoại") && h.fieldError("Mật khẩu"), "Lỗi client hiện dưới từng ô (email, họ tên, phone, mật khẩu)");
    const roleBoxes = [...h.modal().querySelectorAll("label.check")];
    ok(roleBoxes.length >= 4, "Có checkbox vai trò khi thêm mới (có roles:assign)");

    // Thêm hợp lệ, email viết hoa + khoảng trắng, chọn vai trò Kiểm toán viên
    h.setVal(h.fieldInput("Email"), `  ${U.toUpperCase()}@Test.Hust.Edu.Vn `);
    h.setVal(h.fieldInput("Họ tên"), "  Người Kiểm Thử Giao Diện ");
    h.setVal(h.fieldInput("Số điện thoại"), "");
    h.setVal(h.fieldInput("Mật khẩu"), "Init@2026");
    h.click(roleBoxes.find((l) => l.textContent.includes("(auditor")).querySelector("input"));
    h.click(h.btns("Lưu", h.modal())[0]);
    await waitFor(() => h.toast().includes("Tạo người dùng thành công"), 10000, "create toast");
    ok(!h.modal(), "Modal đóng sau khi tạo");
    await waitFor(() => h.rows()[0]?.textContent.includes(`${U}@test.hust.edu.vn`), 10000, "new row");
    const r0 = h.rows()[0].textContent;
    ok(r0.includes("Người Kiểm Thử Giao Diện") && r0.includes("Kiểm toán viên"), "Dòng mới: đã trim, email chữ thường, vai trò đúng (danh sách được gọi lại)");
    ok(h.d.querySelector(".pagination").textContent.includes(`Tổng ${total0 + 1}`), "Tổng tăng 1");

    // Trùng email → lỗi dưới ô Email
    h.click(h.btns("+ Thêm người dùng")[0]);
    await waitFor(() => h.modal(), 5000, "modal");
    h.setVal(h.fieldInput("Email"), `${U}@test.hust.edu.vn`);
    h.setVal(h.fieldInput("Họ tên"), "Trùng Email");
    h.setVal(h.fieldInput("Mật khẩu"), "Init@2026");
    h.click(h.btns("Lưu", h.modal())[0]);
    await waitFor(() => h.fieldError("Email"), 10000, "409 email");
    ok(h.fieldError("Email") === "Email đã được sử dụng.", "409 EMAIL_ALREADY_EXISTS hiện dưới ô Email");
    h.click(h.btns("Hủy", h.modal())[0]);

    // Sửa – chỉ gửi trường đổi
    const sentBodies = [];
    const origOpen = h.w.XMLHttpRequest.prototype.send;
    h.w.XMLHttpRequest.prototype.send = function (body) { if (body) sentBodies.push(body); return origOpen.call(this, body); };
    h.click([...h.rows()[0].querySelectorAll("button")].find((b) => b.textContent === "Sửa"));
    await waitFor(() => h.modal(), 5000, "edit modal");
    ok(!h.fieldInput("Mật khẩu"), "Modal sửa không có ô Mật khẩu");
    ok(!h.modal().querySelector("label.check"), "Modal sửa không có checkbox vai trò");
    h.setVal(h.fieldInput("Số điện thoại"), "+84911222333");
    h.click(h.btns("Lưu", h.modal())[0]);
    await waitFor(() => h.toast().includes("Cập nhật người dùng thành công"), 10000, "edit toast");
    ok(sentBodies.length === 1 && sentBodies[0] === JSON.stringify({ phone: "+84911222333" }), "PATCH chỉ gửi trường thay đổi: " + sentBodies.join(" | "));
    h.w.XMLHttpRequest.prototype.send = origOpen;

    // Khóa
    await waitFor(() => !h.modal(), 3000);
    h.click([...h.rows()[0].querySelectorAll("button")].find((b) => b.textContent === "Khóa"));
    await waitFor(() => h.rows()[0].textContent.includes("Đã khóa"), 10000, "locked badge");
    ok(h.toast().includes("Đã khóa"), "Khóa → toast + badge Đã khóa");

    // Gán vai trò (Promise.allSettled): thêm Trợ giảng, bỏ Kiểm toán viên
    h.click([...h.rows()[0].querySelectorAll("button")].find((b) => b.textContent === "Vai trò"));
    await waitFor(() => h.modal(), 5000, "assign modal");
    const ls = [...h.modal().querySelectorAll("label.check")];
    h.click(ls.find((l) => l.textContent.includes("tro-giang")).querySelector("input"));
    h.click(ls.find((l) => l.textContent.includes("(auditor")).querySelector("input"));
    h.click(h.btns("Lưu", h.modal())[0]);
    await waitFor(() => h.toast().includes("Đã cập nhật vai trò"), 10000, "assign toast");
    await waitFor(() => h.rows()[0].textContent.includes("Trợ giảng") && !h.rows()[0].textContent.includes("Kiểm toán viên"), 10000, "roles updated");
    ok(true, "Gán Trợ giảng + gỡ Kiểm toán viên song song, danh sách cập nhật");

    // Tìm kiếm debounce
    h.setVal(h.d.querySelector(".toolbar input"), "nguyen");
    await sleep(200);
    ok(!h.rows().every((r) => r.textContent.toLowerCase().includes("nguyen")), "Chưa lọc trước 400ms (debounce)");
    await waitFor(() => h.rows().length > 0 && h.rows().every((r) => r.textContent.toLowerCase().includes("nguyen")), 5000, "search");
    ok(true, "Sau 400ms chỉ còn bản ghi chứa 'nguyen'");
    h.setVal(h.d.querySelector(".toolbar input"), "");
    await waitFor(() => h.rows().length === 5, 5000, "reset search");

    // Phân trang: trang 2 với 5 dòng/trang bắt đầu từ STT 6
    const prev = h.btns("Prev")[0];
    ok(prev.disabled, "Prev disabled ở trang 1");
    h.click(h.btns("Next")[0]);
    await waitFor(() => h.rows()[0]?.firstElementChild.textContent === "6", 5000, "page 2");
    ok(h.d.querySelector(".pagination").textContent.includes("Trang 2/"), "Trang 2: STT bắt đầu từ 6");
    ok(h.btns("Next")[0].disabled, "Next disabled ở trang cuối");
    h.setVal(h.d.querySelector(".pagination select"), "10");
    await waitFor(() => h.d.querySelector(".pagination").textContent.includes("Trang 1/1"), 5000, "limit 10");
    ok(h.rows()[0].firstElementChild.textContent === "1", "Đổi số dòng/trang → về trang 1");

    // Lọc vai trò
    const roleSel = h.d.querySelectorAll(".toolbar select")[1];
    const opt = [...roleSel.options].find((o) => o.textContent === "Trợ giảng");
    h.setVal(roleSel, opt.value);
    await waitFor(() => h.rows().length === 2, 5000, "role filter");
    ok(h.rows().every((r) => r.textContent.includes("Trợ giảng")), "Lọc theo vai trò Trợ giảng");
    h.setVal(roleSel, "");
    await waitFor(() => h.rows().length > 2, 5000);

    // Xóa
    const target = h.rows().find((r) => r.textContent.includes(`${U}@`));
    h.click([...target.querySelectorAll("button")].find((b) => b.textContent === "Xóa"));
    await waitFor(() => h.toast().includes("Đã xóa"), 10000, "delete toast");
    await waitFor(() => !h.d.body.textContent.includes(`${U}@`), 5000, "row gone");
    ok(true, "Xóa (có confirm) → dòng biến mất");

    // Vai trò: thêm, sửa, xóa
    h.click(h.btns("Vai trò", h.d.querySelector(".tabs"))[0]);
    await waitFor(() => h.btns("+ Thêm vai trò").length, 5000, "roles tab");
    h.click(h.btns("+ Thêm vai trò")[0]);
    await waitFor(() => h.modal(), 5000, "role modal");
    ok(h.modal().querySelectorAll(".perm-group").length === 3, "Quyền nhóm theo resource (3 nhóm)");
    h.setVal(h.fieldInput("Mã vai trò"), "Sai Ma");
    h.setVal(h.fieldInput("Tên vai trò"), "Kiểm thử UI");
    h.click(h.btns("Lưu", h.modal())[0]);
    await waitFor(() => h.fieldError("Mã vai trò"), 3000, "code err");
    ok(true, "Mã vai trò sai regex → lỗi dưới ô");
    h.setVal(h.fieldInput("Mã vai trò"), "kiem-thu-" + U);
    const permBox = [...h.modal().querySelectorAll("label.check")].find((l) => l.textContent.includes("users:read"));
    h.click(permBox.querySelector("input"));
    h.click(h.btns("Lưu", h.modal())[0]);
    await waitFor(() => h.toast().includes("Đã tạo vai trò"), 10000, "role created");
    await waitFor(() => h.d.body.textContent.includes("kiem-thu-" + U), 5000);
    ok(true, "Tạo vai trò mới → xuất hiện trong bảng");
    // Sửa vai trò hệ thống: checkbox quyền disabled
    const sysRow = h.rows().find((r) => r.textContent.includes("auditor"));
    h.click([...sysRow.querySelectorAll("button")].find((b) => b.textContent === "Sửa"));
    await waitFor(() => h.modal(), 5000);
    ok(!h.fieldInput("Mã vai trò"), "Modal sửa không có ô Mã vai trò");
    ok([...h.modal().querySelectorAll("label.check input")].every((i) => i.disabled), "Vai trò hệ thống: mọi checkbox quyền disabled");
    h.click(h.btns("Hủy", h.modal())[0]);
    // Xóa vai trò đang dùng → 409 thông điệp server
    const tgRow = h.rows().find((r) => r.textContent.includes("tro-giang"));
    h.click([...tgRow.querySelectorAll("button")].find((b) => b.textContent === "Xóa"));
    await waitFor(() => h.toast().includes("đang được gán"), 10000, "409 role in use");
    ok(true, "Xóa vai trò đang dùng → toast đỏ với thông điệp 409 của server");
    const newRow = h.rows().find((r) => r.textContent.includes("kiem-thu-" + U));
    h.click([...newRow.querySelectorAll("button")].find((b) => b.textContent === "Xóa"));
    await waitFor(() => h.toast().includes("Đã xóa vai trò"), 10000, "role deleted");
    ok(true, "Xóa vai trò tùy chỉnh chưa dùng → thành công");

    // Phiên hết hạn: xóa token rồi thao tác → về màn hình đăng nhập
    h.w.sessionStorage.clear();
    h.click(h.btns("Người dùng", h.d.querySelector(".tabs"))[0]);
    await waitFor(() => h.d.querySelector("form.login"), 10000, "back to login");
    ok(h.toast().includes("Phiên đăng nhập đã hết hạn"), "Mất token → về đăng nhập + 'Phiên đăng nhập đã hết hạn'");
    dom.window.close();
  }

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("ERROR", e.message); console.log(`\n${pass} PASS, ${fail} FAIL (dừng giữa chừng)`); process.exit(1); });
