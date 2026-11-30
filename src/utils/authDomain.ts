// ============================================================
// Campus Marketplace — College Email Domain Helper
// ============================================================

export const ALLOWED_COLLEGE_DOMAIN = 'medhaviskillsuniversity.edu.in';

export function isCollegeEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${ALLOWED_COLLEGE_DOMAIN}`);
}
