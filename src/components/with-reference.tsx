/** A sentence with a payment's reference in it ("GD-2CV79F"), which a line must not break at its hyphen: it is compared with the bank's, letter by letter (DAN-272). */
export function WithReference({ words, reference }: { words: string; reference: string }) {
  const [before, after] = words.split("{reference}");
  return (
    <>
      {before}
      <span className="whitespace-nowrap">{reference}</span>
      {after}
    </>
  );
}
