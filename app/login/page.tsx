import LoginForm from './form';

export default async function Page({ searchParams }: { searchParams: Promise<{ a?: string }> }) {
  return <LoginForm initial={(await searchParams).a === 'panel' ? 'admin' : 'door'} />;
}
