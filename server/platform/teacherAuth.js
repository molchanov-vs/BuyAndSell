export function isTeacherPasswordValid(password) {
  const expected = process.env.TEACHER_PASSWORD || '1357';
  return String(password || '') === expected;
}
