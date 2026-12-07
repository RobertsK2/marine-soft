export function MapCoverage({ mappedCount, unmappedCount }: { mappedCount: number; unmappedCount: number }) {
  return <p className="map-coverage">
    <span>{mappedCount} of {mappedCount + unmappedCount} mapped</span>
    {unmappedCount > 0 && <span className="map-coverage-pending">{unmappedCount} awaiting geometry</span>}
  </p>;
}
