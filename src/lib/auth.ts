import { auth, currentUser } from "@clerk/nextjs/server";

export type Actor = { id: string; label: string };

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

export async function requestActor(request: Request): Promise<Actor | null> {
  const header = request.headers.get("x-demo-password");
  if (header !== null) {
    const password = process.env.DEMO_PASSWORD;
    const allowed = process.env.NODE_ENV !== "production" && !!password && (await sameSecret(header, password));
    return allowed ? { id: "local-script", label: "local test script" } : null;
  }

  const { userId } = await auth();
  if (!userId) return null;
  const user = await currentUser();
  return { id: userId, label: user?.primaryEmailAddress?.emailAddress ?? userId };
}

/** The signed-in clerk, for Server Actions (which have no Request object). */
export async function currentActor(): Promise<Actor | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const user = await currentUser();
  return { id: userId, label: user?.primaryEmailAddress?.emailAddress ?? userId };
}
