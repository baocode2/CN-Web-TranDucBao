const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { authenticate } = require("../middleware/auth");
const { fail, detail, userView, isPlainObject, notAllowedFields } = require("../utils/http");
const { validateUserFields, PASSWORD_RE, requireObjectBody } = require("../utils/validate");

const router = express.Router();
const ACCESS_TTL = Number(process.env.ACCESS_TOKEN_TTL || 3600);

// Hash giả để so sánh khi không có user -> thời gian phản hồi tương đương, không lộ email tồn tại hay không
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

// Mở rộng: giới hạn số lần đăng nhập sai (429). Lưu trong bộ nhớ theo cặp IP + email.
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const failedLogins = new Map(); // key -> { count, first }
const throttleKey = (req, email) => `${req.ip}|${email}`;
function retryAfterSeconds(key) {
  const rec = failedLogins.get(key);
  if (!rec) return 0;
  const left = rec.first + WINDOW_MS - Date.now();
  if (left <= 0) {
    failedLogins.delete(key);
    return 0;
  }
  return rec.count >= MAX_FAILS ? Math.ceil(left / 1000) : 0;
}
function recordFail(key) {
  const rec = failedLogins.get(key);
  if (!rec || rec.first + WINDOW_MS <= Date.now()) failedLogins.set(key, { count: 1, first: Date.now() });
  else rec.count += 1;
}

// A1. POST /auth/tokens – Đăng nhập
router.post("/auth/tokens", async (req, res) => {
  const body = isPlainObject(req.body) ? req.body : {};
  const { grantType, email, password } = body;
  const details = [];
  if (grantType !== "password") details.push(detail("grantType", "UNSUPPORTED", "grantType phải là 'password'."));
  if (!email || typeof email !== "string") details.push(detail("email", "REQUIRED", "Thiếu email."));
  if (!password || typeof password !== "string") details.push(detail("password", "REQUIRED", "Thiếu mật khẩu."));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const normEmail = email.trim().toLowerCase();
  const key = throttleKey(req, normEmail);
  const wait = retryAfterSeconds(key);
  if (wait > 0) {
    res.set("Retry-After", String(wait));
    return fail(res, 429, "TOO_MANY_REQUESTS", `Đăng nhập sai quá nhiều lần. Thử lại sau ${Math.ceil(wait / 60)} phút.`);
  }

  // Tài khoản deleted coi như không tồn tại (BR-08)
  const user = await User.findOne({ email: normEmail, status: { $ne: "deleted" } }).select("+passwordHash");
  const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  // Sai email hay sai mật khẩu đều cùng một thông điệp (không cho dò email)
  if (!user || !ok) {
    recordFail(key);
    return fail(res, 401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.");
  }
  failedLogins.delete(key);

  // Chỉ báo bị khóa khi đã đúng mật khẩu (BR-08)
  if (user.status === "locked") return fail(res, 403, "ACCOUNT_LOCKED", "Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.");

  user.lastLoginAt = new Date();
  await user.save();

  // Payload chỉ chứa sub — không nhúng quyền vào token (BR-07)
  const accessToken = jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, {
    expiresIn: ACCESS_TTL,
    algorithm: "HS256",
  });
  res.set("Cache-Control", "no-store");
  res.json({ tokenType: "Bearer", accessToken, expiresIn: ACCESS_TTL });
});

// M1. GET /me – Hồ sơ + vai trò + quyền hiệu lực
router.get("/me", authenticate, (req, res) => {
  res.json({ ...userView(req.user), permissions: [...req.permissions].sort() });
});

// Mở rộng: PATCH /me – tự sửa họ tên, số điện thoại (không được tự đổi email, trạng thái, vai trò)
router.patch("/me", authenticate, requireObjectBody, async (req, res) => {
  const body = req.body;
  const details = notAllowedFields(body, ["fullName", "phone"]);
  details.push(...validateUserFields(body, { required: [] }));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);
  const user = req.user;
  if ("fullName" in body) user.fullName = body.fullName;
  if ("phone" in body) user.phone = body.phone ? body.phone.trim() : null;
  await user.save();
  res.json({ ...userView(user), permissions: [...req.permissions].sort() });
});

// Mở rộng: PUT /me/password – đổi mật khẩu của chính mình
router.put("/me/password", authenticate, requireObjectBody, async (req, res) => {
  const body = req.body;
  const details = notAllowedFields(body, ["currentPassword", "newPassword"]);
  if (!body.currentPassword || typeof body.currentPassword !== "string")
    details.push(detail("currentPassword", "REQUIRED", "Thiếu mật khẩu hiện tại."));
  if (!body.newPassword || typeof body.newPassword !== "string")
    details.push(detail("newPassword", "REQUIRED", "Thiếu mật khẩu mới."));
  else if (!PASSWORD_RE.test(body.newPassword))
    details.push(detail("newPassword", "WEAK_PASSWORD", "Mật khẩu tối thiểu 8 ký tự, có chữ hoa, chữ số và ký tự đặc biệt."));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const user = await User.findById(req.user._id).select("+passwordHash");
  if (!(await bcrypt.compare(body.currentPassword, user.passwordHash)))
    return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", [
      detail("currentPassword", "INVALID_VALUE", "Mật khẩu hiện tại không đúng."),
    ]);
  user.passwordHash = await bcrypt.hash(body.newPassword, 10);
  await user.save();
  res.status(204).end();
});

module.exports = router;
