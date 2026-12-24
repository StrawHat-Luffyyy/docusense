import { OrganizationSwitcher } from "@clerk/nextjs";

export function TenantSwitcher() {
  return (
    <OrganizationSwitcher
      hidePersonal={true}
      afterSelectOrganizationUrl="/dashboard"
      afterCreateOrganizationUrl="/dashboard"
      appearance={{
        elements: {
          rootBox: "w-full",
          organizationSwitcherTrigger:
            "w-full h-9 justify-between rounded px-2 hover:bg-muted transition-colors",
          organizationPreviewTextContainer: "text-sm",
          organizationPreviewMainIdentifier: "font-medium text-foreground",
          organizationPreviewSecondaryIdentifier:
            "text-muted-foreground text-xs",
        },
      }}
    />
  );
}
