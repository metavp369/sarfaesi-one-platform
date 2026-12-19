import { Card, Wordmark } from '@sarfaesi/ui';
import { SignInForm } from './sign-in-form';

export default function SignIn() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <Wordmark />
        <h1 className="mt-6 text-lg font-semibold">Administrator sign-in</h1>
        <SignInForm />
      </Card>
    </div>
  );
}
