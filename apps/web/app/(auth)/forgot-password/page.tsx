import { ForgotPassword } from "@/components/auth/ForgotPassword";
import { AuthShell } from "@/components/auth/AuthShell";

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Reset password"
      description="Get back to your documents in a couple of steps."
    >
      <ForgotPassword />
    </AuthShell>
  );
}
