// Dữ liệu cho môi trường kiểm thử (MongoDB in-memory). Không dùng cho dữ liệu thật.
const { PERMISSIONS, ROLES } = require("../seed-data");

const USERS = [
  { email: "admin@test.hust.edu.vn", fullName: "Quản Trị Viên", phone: "+84900000001", password: "Admin@2026", roles: ["super-admin"] },
  { email: "manager@test.hust.edu.vn", fullName: "Lê Quản Lý", phone: "+84900000002", password: "Manager@2026", roles: ["user-manager"] },
  { email: "auditor@test.hust.edu.vn", fullName: "Phạm Kiểm Toán", phone: null, password: "Auditor@2026", roles: ["auditor"] },
  { email: "an.nguyen@test.hust.edu.vn", fullName: "Nguyễn Văn An", phone: "+84912345678", password: "Member@2026", roles: ["member"] },
  { email: "binh.nguyen@test.hust.edu.vn", fullName: "Nguyễn Thị Bình", phone: null, password: "Member@2026", roles: ["member", "tro-giang"] },
  { email: "cuong.hoang@test.hust.edu.vn", fullName: "Hoàng Văn Cường", phone: null, password: "Member@2026", roles: ["member"] },
  { email: "dung.do@test.hust.edu.vn", fullName: "Đỗ Thị Dung", phone: null, password: "Member@2026", roles: ["member"] },
  { email: "em.vu@test.hust.edu.vn", fullName: "Vũ Minh Em", phone: null, password: "Member@2026", roles: ["member"] },
  { email: "nguyen.locked@test.hust.edu.vn", fullName: "Trần Bị Khóa", phone: null, password: "Locked@2026", roles: ["member"], status: "locked" },
];

module.exports = { PERMISSIONS, ROLES, USERS };
