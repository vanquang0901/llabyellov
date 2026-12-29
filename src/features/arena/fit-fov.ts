/** Khung hình hẹp hơn tỉ lệ này thì nới góc nhìn dọc để không mất hai bên sân. */
const DESIGN_ASPECT = 1.6;
const MAX_FOV = 88;
const DEGREES = Math.PI / 180;

/**
 * Góc nhìn dọc (độ) thật sự dùng để vẽ một góc máy có góc nhìn `fov` trên khung hình tỉ lệ `aspect`.
 * Tách riêng, không dùng three.js, để nơi tính góc máy ngoài cảnh 3D cũng biết khung hình rộng tới đâu.
 */
export function fitFov(fov: number, aspect: number) {
  if (aspect >= DESIGN_ASPECT) return fov;
  const halfWidth = Math.tan((fov / 2) * DEGREES) * DESIGN_ASPECT;
  return Math.min(MAX_FOV, (Math.atan(halfWidth / aspect) / DEGREES) * 2);
}

/** Nửa bề ngang của khung hình ở khoảng cách 1 mét trước camera, mét. */
export const getHalfWidth = (fov: number, aspect: number) => Math.tan((fitFov(fov, aspect) / 2) * DEGREES) * aspect;
