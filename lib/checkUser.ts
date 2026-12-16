import { getServerSession } from "@/lib/auth";
import { db } from "./prisma";

export const checkUser = async () => {
  const session = await getServerSession();
  if (!session?.user) return null;

  try {
    return await db.user.findUnique({
      where: { id: session.user.id },
    });
  } catch (error) {
    console.error("checkUser error:", error);
    return null;
  }
};
