import Link from "next/link";
import { DishArt } from "@/components/DishArt";

export default function NotFound() {
  return (
    <main className="grid h-full place-content-center justify-items-center px-4 text-center">
      <DishArt name="Pani Puri" className="size-32" />
      <h1 className="mt-6 font-display text-3xl font-extrabold">This page is not on the menu</h1>
      <Link href="/" className="btn-main mt-6">Back to Genie</Link>
    </main>
  );
}
