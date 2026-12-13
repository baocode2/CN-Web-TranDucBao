const express = require("express");
const Role = require("../models/Role");
const User = require("../models/User");
const Permission = require("../models/Permission");
const { authenticate, requirePermission } = require("../middleware/auth");
const { missingPermissions } = require("../utils/rbac");
const { validateRoleFields, requireObjectBody, ROLE_CODE_RE, isBlank } = require("../utils/validate");
const {
  fail,
  detail,
  notAllowedFields,
  isObjectId,
  parsePaging,
  parseSort,
  escapeRegex,
  pageMeta,
  roleView,
  userView,
  permissionView,
} = require("../utils/http");

const router = express.Router();
router.use(authenticate);

// Số người dùng (chưa bị xóa) đang mang role
const countUsers = (roleId) => User.countDocuments({ roles: roleId, status: { $ne: "deleted" } });

async function loadRole(req, res, next) {
  const { roleId } = req.params;
  const role = isObjectId(roleId) ? await Role.findById(roleId) : null;
  if (!role) return fail(res, 404, "ROLE_NOT_FOUND", "Không tìm thấy vai trò.");
  req.role = role;
  next();
}

// Kiểm tra mảng mã quyền: đúng kiểu và tồn tại trong danh mục
async function checkPermissionList(perms) {
  if (!Array.isArray(perms) || !perms.every((p) => typeof p === "string"))
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Dữ liệu đầu vào không hợp lệ.",
      details: [detail("permissions", "INVALID_TYPE", "permissions phải là mảng mã quyền.")],
    };
  const known = new Set((await Permission.find({ code: { $in: perms } })).map((p) => p.code));
  const unknown = [...new Set(perms.filter((p) => !known.has(p)))];
  if (unknown.length)
    return {
      status: 400,
      code: "PERMISSION_NOT_FOUND",
      message: `Quyền không tồn tại: ${unknown.join(", ")}.`,
      details: unknown.map((p) => detail("permissions", "NOT_FOUND", `Quyền '${p}' không tồn tại.`)),
    };
  return null;
}

// R1. GET /roles – danh sách vai trò
router.get("/", requirePermission("roles:read"), async (req, res) => {
  const q = req.query;
  const details = [];
  for (const k of ["q", "sort", "page", "limit"])
    if (q[k] !== undefined && typeof q[k] !== "string")
      details.push(detail(k, "INVALID_VALUE", `Tham số '${k}' chỉ được truyền một lần.`));
  if (details.length) return fail(res, 400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", details);

  const { page, limit } = parsePaging(q, details);
  const sort = parseSort(q.sort || "name", ["name", "code", "createdAt"], details);
  if (details.length) return fail(res, 400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", details);

  const filter = {};
  const keyword = (q.q || "").trim();
  if (keyword) {
    const re = { $regex: escapeRegex(keyword), $options: "i" };
    filter.$or = [{ name: re }, { code: re }];
  }

  const [roles, totalItems] = await Promise.all([
    Role.find(filter)
      .sort({ ...sort, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Role.countDocuments(filter),
  ]);
  const counts = await Promise.all(roles.map((r) => countUsers(r._id)));
  res.json({ data: roles.map((r, i) => roleView(r, counts[i])), meta: pageMeta(page, limit, totalItems) });
});

// R2. POST /roles – tạo vai trò
router.post("/", requirePermission("roles:create"), requireObjectBody, async (req, res) => {
  const body = req.body;
  const details = notAllowedFields(body, ["code", "name", "description", "permissions"]);
  if (isBlank(body.code)) details.push(detail("code", "REQUIRED", "Mã vai trò không được để trống."));
  else if (typeof body.code !== "string" || !ROLE_CODE_RE.test(body.code.trim()))
    details.push(
      detail("code", "INVALID_VALUE", "Mã vai trò: chữ thường, số, gạch nối; 3–50 ký tự; bắt đầu bằng chữ.")
    );
  details.push(...validateRoleFields(body, { required: ["name"] }));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const perms = body.permissions === undefined ? [] : body.permissions;
  const problem = await checkPermissionList(perms);
  if (problem) return fail(res, problem.status, problem.code, problem.message, problem.details);

  // Chống leo thang: chỉ được cấp cho vai trò những quyền mình có (BR-02)
  const missing = missingPermissions(perms, req.permissions);
  if (missing.length)
    return fail(res, 403, "PRIVILEGE_ESCALATION", `Bạn không thể cấp quyền mà mình không có: ${missing.join(", ")}.`);

  const code = body.code.trim();
  if (await Role.exists({ code })) return fail(res, 409, "ROLE_CODE_EXISTS", "Mã vai trò đã tồn tại.");

  const role = await Role.create({
    code,
    name: body.name,
    description: isBlank(body.description) ? null : body.description.trim(),
    permissions: [...new Set(perms)],
    // isSystem không nhận từ client: luôn false với vai trò tự tạo
  });
  res.status(201).location(`${req.baseUrl}/${role._id}`).json(roleView(role, 0));
});

// R3. GET /roles/:roleId – chi tiết
router.get("/:roleId", requirePermission("roles:read"), loadRole, async (req, res) => {
  res.json(roleView(req.role, await countUsers(req.role._id)));
});

// R4. PATCH /roles/:roleId – sửa tên, mô tả
router.patch("/:roleId", requirePermission("roles:update"), requireObjectBody, loadRole, async (req, res) => {
  const body = req.body;
  const details = notAllowedFields(body, ["name", "description"]);
  details.push(...validateRoleFields(body, { required: [] }));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const role = req.role;
  if ("name" in body) role.name = body.name;
  if ("description" in body) role.description = isBlank(body.description) ? null : body.description.trim();
  await role.save();
  res.json(roleView(role, await countUsers(role._id)));
});

// R5. DELETE /roles/:roleId – xóa vai trò
router.delete("/:roleId", requirePermission("roles:delete"), loadRole, async (req, res) => {
  const role = req.role;
  if (role.isSystem) return fail(res, 409, "SYSTEM_ROLE_PROTECTED", "Không thể xóa vai trò hệ thống.");
  const inUse = await countUsers(role._id);
  if (inUse > 0)
    return fail(res, 409, "ROLE_IN_USE", `Vai trò đang được gán cho ${inUse} người dùng, hãy gỡ trước khi xóa.`);
  await role.deleteOne();
  // Dọn tham chiếu còn sót ở các tài khoản đã xóa mềm
  await User.updateMany({ roles: role._id }, { $pull: { roles: role._id } });
  res.status(204).end();
});

// RP1. GET /roles/:roleId/permissions – quyền của vai trò
router.get("/:roleId/permissions", requirePermission("roles:read"), loadRole, async (req, res) => {
  const perms = await Permission.find({ code: { $in: req.role.permissions } }).sort({ resource: 1, code: 1 });
  res.json({ data: perms.map(permissionView), meta: { totalItems: perms.length } });
});

// RP2. PUT /roles/:roleId/permissions – thay TOÀN BỘ bộ quyền
router.put("/:roleId/permissions", requirePermission("roles:update"), requireObjectBody, loadRole, async (req, res) => {
  const body = req.body;
  const role = req.role;

  const details = notAllowedFields(body, ["permissions"]);
  if (body.permissions === undefined) details.push(detail("permissions", "REQUIRED", "Thiếu danh sách permissions."));
  if (details.length) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu đầu vào không hợp lệ.", details);

  const problem = await checkPermissionList(body.permissions);
  if (problem) return fail(res, problem.status, problem.code, problem.message, problem.details);

  if (role.isSystem) return fail(res, 409, "SYSTEM_ROLE_PROTECTED", "Không thể đổi bộ quyền của vai trò hệ thống.");

  // Chống leo thang trên PHẦN THAY ĐỔI: quyền thêm vào và quyền bị bớt đi đều phải là quyền mình có
  const next = [...new Set(body.permissions)];
  const added = next.filter((p) => !role.permissions.includes(p));
  const removed = role.permissions.filter((p) => !next.includes(p));
  const missing = missingPermissions([...added, ...removed], req.permissions);
  if (missing.length)
    return fail(
      res,
      403,
      "PRIVILEGE_ESCALATION",
      `Bạn không thể thêm/bớt quyền mà mình không có: ${missing.join(", ")}.`
    );

  role.permissions = next;
  await role.save();
  res.json(roleView(role, await countUsers(role._id)));
});

// Mở rộng: GET /roles/:roleId/users – người dùng đang mang vai trò
router.get("/:roleId/users", requirePermission("roles:read", "users:read"), loadRole, async (req, res) => {
  const details = [];
  const { page, limit } = parsePaging(req.query, details);
  if (details.length) return fail(res, 400, "INVALID_QUERY_PARAMETER", "Tham số truy vấn không hợp lệ.", details);
  const filter = { roles: req.role._id, status: { $ne: "deleted" } };
  const [items, totalItems] = await Promise.all([
    User.find(filter)
      .sort({ fullName: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("roles"),
    User.countDocuments(filter),
  ]);
  res.json({ data: items.map(userView), meta: pageMeta(page, limit, totalItems) });
});

module.exports = router;
