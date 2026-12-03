import MentorLayoutClient from "@/components/mentor/MentorLayoutClient";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/app/actions/profile";
import { UserRole } from "@/types/user";

export const metadata = {
  title: "Instructor Portal | TechStorm Global",
  description: "Manage your courses and students.",
};

export default async function MentorLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let session;
  try {
    session = await auth();
  } catch {
    redirect("/login?reason=session_expired&callbackUrl=/mentor");
  }

  const isExpired = session?.error === "SessionExpired";
  if (!session?.user || isExpired) {
    redirect(
      isExpired
        ? "/login?reason=session_expired&callbackUrl=/mentor"
        : "/login?callbackUrl=/mentor"
    );
  }

  if (session.user.role !== UserRole.MENTOR && session.user.role !== UserRole.ADMIN) {
    redirect("/mentee");
  }

  const profile = await getMyProfile();
  // Explicitly pick safe fields so backend accessToken is never serialized to Client Components
  const currentUser = {
    id: session.user.id,
    name: profile?.name ?? session.user.name,
    email: session.user.email,
    image: profile?.image ?? session.user.image,
    role: session.user.role,
  };

  return <MentorLayoutClient user={currentUser}>{children}</MentorLayoutClient>;
}
