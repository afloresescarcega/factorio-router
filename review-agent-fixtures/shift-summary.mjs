// Isolated fixture for the Dev6 Review Agent dashboard.
// If there are no shifts, the dashboard displays zero.
export function averageShiftOutput(shifts) {
  const total = shifts.reduce((sum, shift) => sum + shift.output, 0);
  return total / shifts.length;
}
