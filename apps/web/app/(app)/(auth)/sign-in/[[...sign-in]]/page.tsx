import { CustomSignIn } from "@/components/auth/CustomSignIn";
import { AuthShell } from "@/components/auth/AuthShell";

export default function SignInPage() {
  return (
    <AuthShell>
      <CustomSignIn />
    </AuthShell>
  );
}
