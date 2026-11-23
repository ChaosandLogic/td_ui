import { Badge } from "@mantine/core";
import type { Role } from "@handoff/shared";

/** Marks items end users created (and can therefore edit or delete). */
export function EndUserBadge({ createdBy }: { createdBy: Role }) {
  if (createdBy !== "user") return null;
  return (
    <Badge size="xs" variant="light" color="grape" ml={6}>
      End user
    </Badge>
  );
}
