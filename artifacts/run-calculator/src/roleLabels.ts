export function getRoleBadgeLabel(isManager: boolean, isSupervisor: boolean): string {
  if (isManager) return "Manager";
  return isSupervisor ? "Supervisor" : "Operator";
}
