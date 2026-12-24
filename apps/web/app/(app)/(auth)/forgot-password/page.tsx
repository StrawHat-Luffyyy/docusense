import { ForgotPassword } from "@/components/auth/ForgotPassword";
import { AuthShell } from "@/components/auth/AuthShell";

export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <ForgotPassword />
    </AuthShell>
  );
}
