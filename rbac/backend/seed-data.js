// Dữ liệu mẫu (mục 1.11 – Dữ liệu tối thiểu).
// ⚠ THAY các giá trị <...> bằng thông tin THẬT trước khi nộp:
//   - bản thân ở vị trí đầu tiên, vai trò super-admin (đúng họ tên, email sinh viên)
//   - thành viên nhóm BTL: ít nhất 1 user-manager, 1 auditor (đúng tên, email)
//   - các bạn ngồi xung quanh: member (đúng tên)
//   - ít nhất 1 vai trò tự tạo (tro-giang) được gán cho ít nhất 1 người

const PERMISSIONS = [
  ["users:read", "Xem danh sách và chi tiết người dùng"],
  ["users:create", "Tạo người dùng"],
  ["users:update", "Sửa thông tin, khóa/mở khóa người dùng"],
  ["users:delete", "Xóa người dùng"],
  ["roles:read", "Xem vai trò và quyền của vai trò"],
  ["roles:create", "Tạo vai trò"],
  ["roles:update", "Sửa vai trò, thay bộ quyền của vai trò"],
  ["roles:delete", "Xóa vai trò"],
  ["roles:assign", "Gán / gỡ vai trò cho người dùng"],
  ["permissions:read", "Xem danh mục quyền"],
].map(([code, description]) => ({ code, resource: code.split(":")[0], action: code.split(":")[1], description }));

// Ma trận quyền mục II.1.5
const ROLES = [
  {
    code: "super-admin",
    name: "Quản trị viên tối cao",
    description: "Toàn quyền hệ thống",
    isSystem: true,
    permissions: PERMISSIONS.map((p) => p.code),
  },
  {
    code: "user-manager",
    name: "Quản lý người dùng",
    description: "Quản lý tài khoản và gán vai trò",
    isSystem: true,
    permissions: ["users:read", "users:create", "users:update", "roles:read", "roles:assign", "permissions:read"],
  },
  {
    code: "auditor",
    name: "Kiểm toán viên",
    description: "Chỉ xem người dùng, vai trò, danh mục quyền",
    isSystem: true,
    permissions: ["users:read", "roles:read", "permissions:read"],
  },
  { code: "member", name: "Thành viên", description: "Người dùng thông thường", isSystem: true, permissions: [] },
  // Vai trò tự tạo (không phải hệ thống)
  {
    code: "tro-giang",
    name: "Trợ giảng",
    description: "Hỗ trợ xem danh sách người dùng",
    isSystem: false,
    permissions: ["users:read", "roles:read"],
  },
];

const USERS = [
  // 1. Bản thân – super-admin
  { email: "<MSSV>@sis.hust.edu.vn", fullName: "Trần Đức Bảo", phone: "+84900000001", password: "Admin@2026", roles: ["super-admin"] },
  // 2–3. Thành viên nhóm BTL
  { email: "<MSSV_TV1>@sis.hust.edu.vn", fullName: "<Họ tên thành viên 1>", phone: "+84900000002", password: "Manager@2026", roles: ["user-manager"] },
  { email: "<MSSV_TV2>@sis.hust.edu.vn", fullName: "<Họ tên thành viên 2>", phone: null, password: "Auditor@2026", roles: ["auditor"] },
  // 4+. Các bạn ngồi xung quanh – member
  { email: "<MSSV_BAN1>@sis.hust.edu.vn", fullName: "<Họ tên bạn 1>", phone: null, password: "Member@2026", roles: ["member"] },
  { email: "<MSSV_BAN2>@sis.hust.edu.vn", fullName: "<Họ tên bạn 2>", phone: null, password: "Member@2026", roles: ["member", "tro-giang"] },
  { email: "<MSSV_BAN3>@sis.hust.edu.vn", fullName: "<Họ tên bạn 3>", phone: null, password: "Member@2026", roles: ["member"] },
];

module.exports = { PERMISSIONS, ROLES, USERS };
