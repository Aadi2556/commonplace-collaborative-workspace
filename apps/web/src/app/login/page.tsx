import { redirect } from "next/navigation";
import Link from "next/link";
import { auth, signIn } from "@/auth";

export default async function LoginPage() {
  const session = await auth();
  if (session?.user) redirect("/");

  return (
    <main className="shell">
      <header className="topbar">
        <Link className="brand" href="/">Commonplace</Link>
        <span className="subtle">Collaborative workspace</span>
      </header>
      <section className="content">
        <h1>Make space for good work.</h1>
        <p className="intro">Sign in to create a workspace and start writing.</p>
        <section className="panel">
          <h2>Continue with</h2>
          <div className="auth-options">
            <form action={async () => {
              "use server";
              await signIn("github", { redirectTo: "/" });
            }}>
              <button type="submit">GitHub</button>
            </form>
            <form action={async () => {
              "use server";
              await signIn("google", { redirectTo: "/" });
            }}>
              <button type="submit">Google</button>
            </form>
          </div>
        </section>
      </section>
    </main>
  );
}
