/** Says that a list did not come. The setup is in the address, so nothing is lost when this loads the whole page again. */
export default function Failed({ packages: { popular, retry }, className = '' }) {
  return (
    <p role="alert" className={`rounded-md border-2 border-alarm px-4 py-3 ${className}`}>
      {popular.length ? 'The full package list could not be loaded, so only well-known tools are shown.' : 'The package list could not be loaded.'}{' '}
      <button type="button" onClick={retry} className="link font-semibold">Try again</button>
    </p>
  );
}
