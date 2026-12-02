import { redirect } from "next/navigation";

// Preserve old links while About is no longer a page in the studio.
export default function AboutPage() {
  redirect("/#work");
}
