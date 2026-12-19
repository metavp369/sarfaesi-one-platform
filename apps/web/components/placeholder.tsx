import { Card, Container } from '@sarfaesi/ui';

export function Placeholder({ title, body }: { title: string; body: string }) {
  return (
    <Container className="py-16">
      <h1 className="text-3xl font-bold text-primary">{title}</h1>
      <Card className="mt-6 text-text-muted">{body}</Card>
    </Container>
  );
}
