import Link from "next/link";

export default function NotFound() {
  return (
    <main className="lost">
      <h1>Nothing in this vessel.</h1>
      <p>There is only one page here, and this address isn&rsquo;t it. If you followed a shared line, the link may have been cut short.</p>
      <Link href="/">Open queueglass</Link>
    </main>
  );
}
