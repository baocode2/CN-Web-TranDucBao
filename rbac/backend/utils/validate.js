const { detail, isPlainObject, fail } = require("./http");

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const PHONE_RE = /^\+[1-9]\d{7,14}$/;
const PASSWORD_RE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
const ROLE_CODE_RE = /^[a-z][a-z0-9-]{2,49}$/;

const isBlank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

// Kiểm tra email / fullName / phone (chỉ những trường có trong body, trừ trường bắt buộc)
function validateUserFields(body, { required }) {
  const details = [];

  if ("email" in body || required.includes("email")) {
    if (isBlank(body.email)) details.push(detail("email", "REQUIRED", "Email không được để trống."));
    else if (typeof body.email !== "string" || !EMAIL_RE.test(body.email.trim()))
      details.push(detail("email", "INVALID_VALUE", "Email không đúng định dạng."));
  }

  if ("fullName" in body || required.includes("fullName")) {
    if (isBlank(body.fullName)) details.push(detail("fullName", "REQUIRED", "Họ tên không được để trống."));
    else if (typeof body.fullName !== "string") details.push(detail("fullName", "INVALID_TYPE", "Họ tên phải là chuỗi."));
    else {
      const len = body.fullName.trim().length;
      if (len < 2) details.push(detail("fullName", "TOO_SHORT", "Họ tên phải có ít nhất 2 ký tự."));
      if (len > 100) details.push(detail("fullName", "TOO_LONG", "Họ tên tối đa 100 ký tự."));
    }
  }

  // phone không bắt buộc: null hoặc "" nghĩa là không có số điện thoại
  if ("phone" in body && !isBlank(body.phone)) {
    if (typeof body.phone !== "string" || !PHONE_RE.test(body.phone.trim()))
      details.push(detail("phone", "INVALID_VALUE", "Số điện thoại theo định dạng E.164, ví dụ +84912345678."));
  }

  return details;
}

// Kiểm tra name / description của vai trò
function validateRoleFields(body, { required }) {
  const details = [];
  if ("name" in body || required.includes("name")) {
    if (isBlank(body.name)) details.push(detail("name", "REQUIRED", "Tên vai trò không được để trống."));
    else if (typeof body.name !== "string") details.push(detail("name", "INVALID_TYPE", "Tên vai trò phải là chuỗi."));
    else {
      const len = body.name.trim().length;
      if (len < 2) details.push(detail("name", "TOO_SHORT", "Tên vai trò phải có ít nhất 2 ký tự."));
      if (len > 100) details.push(detail("name", "TOO_LONG", "Tên vai trò tối đa 100 ký tự."));
    }
  }
  if ("description" in body && body.description !== null && typeof body.description !== "string")
    details.push(detail("description", "INVALID_TYPE", "Mô tả phải là chuỗi."));
  return details;
}

// Body của POST/PATCH/PUT phải là object JSON
function requireObjectBody(req, res, next) {
  if (req.body === undefined) req.body = {};
  if (!isPlainObject(req.body))
    return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", [
      detail("body", "INVALID_TYPE", "Body phải là một đối tượng JSON."),
    ]);
  next();
}

module.exports = {
  EMAIL_RE,
  PHONE_RE,
  PASSWORD_RE,
  ROLE_CODE_RE,
  isBlank,
  validateUserFields,
  validateRoleFields,
  requireObjectBody,
};
