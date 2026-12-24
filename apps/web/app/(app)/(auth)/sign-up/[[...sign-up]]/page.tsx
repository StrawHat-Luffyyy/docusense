import { CustomSignUp } from "@/components/auth/CustomSignUp";
import { AuthShell } from "@/components/auth/AuthShell";

export default function SignUpPage() {
  return (
    <AuthShell>
      <CustomSignUp />
    </AuthShell>
  );
}
