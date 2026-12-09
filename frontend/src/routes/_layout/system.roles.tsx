import { createFileRoute } from "@tanstack/react-router"
import { RoleManagement } from "@/components/Roles/RoleManagement"

export const Route = createFileRoute("/_layout/system/roles")({
  component: RoleManagement,
})
