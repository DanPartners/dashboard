import Link from "next/link";
import { DanMark } from "@/components/mark";
import { buttonClass } from "@/components/button-style";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-[70dvh] max-w-md flex-col justify-center px-5">
      <DanMark size={56} title="Dan" />
      <h1 className="mt-4 type-page">Not on this slip</h1>
      <p className="mt-3 text-ink-soft">That page is not part of the counter.</p>
      <Link href="/" className={`${buttonClass("accent")} mt-6 self-start`}>
        Back to Dan
      </Link>
    </main>
  );
}
