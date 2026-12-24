import type { Metadata } from "next";
import { StaffFrame } from "@/features/auth/components/StaffFrame";
import { StaffSignIn } from "@/features/auth/components/StaffSignIn";

export const metadata: Metadata = { title: "Админ нэвтрэх" };

export default function StaffLoginPage() {
  return <StaffFrame><StaffSignIn /></StaffFrame>;
}
