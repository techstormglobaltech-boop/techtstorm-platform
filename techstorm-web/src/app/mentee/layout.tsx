import MenteeLayoutClient from "@/components/mentee/MenteeLayoutClient";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/app/actions/profile";
import { UserRole } from "@/types/user";

export const metadata = {
  title: "My Portal | TechStorm Global",
  description: "Manage your learning journey.",
};

export default async function MenteeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let session;
  try {
    session = await auth();
  } catch (error) {
    console.error("MenteeLayout Auth Error:", error);
    redirect("/login?reason=session_expired&callbackUrl=/mentee");
  }

  const isExpired = session?.error === "SessionExpired";
  if (!session?.user || isExpired) {
    redirect(
      isExpired
        ? "/login?reason=session_expired&callbackUrl=/mentee"
        : "/login?callbackUrl=/mentee"
    );
  }

  if (session.user.role === UserRole.MENTOR) {
    redirect("/mentor");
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

  return <MenteeLayoutClient user={currentUser}>{children}</MenteeLayoutClient>;
}
