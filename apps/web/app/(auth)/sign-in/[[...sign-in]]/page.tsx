import { CustomSignIn } from "@/components/auth/CustomSignIn";
import { AuthShell } from "@/components/auth/AuthShell";

export default function SignInPage() {
  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to continue asking questions about your documents."
    >
      <CustomSignIn />
    </AuthShell>
  );
}
