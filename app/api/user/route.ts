import { checkUser } from "@/lib/checkUser";

export async function GET() {
  const user = await checkUser();
  if (!user) {
    return Response.json({ user: null }, { status: 200 });
  }
  return Response.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      imageUrl: user.imageUrl,
      credits: user.credits,
      plan: user.plan,
    },
  });
}
