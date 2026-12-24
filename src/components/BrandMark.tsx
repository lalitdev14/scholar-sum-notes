/** The LectureLoop mark: an open notebook with a loop across its pages. Follows the text colour. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      data-testid="brand-mark"
    >
      <path
        d="M16 5C12.6 2.3 7.4 1.9 2 2.4v17.2c5.400-.5 10.600-.1 14 2.500 3.400-2.600 8.600-3 14-2.500V2.400C24.600 1.900 19.400 2.300 16 5Z"
        fill="currentColor"
        fillOpacity=".16"
      />
      <path d="M16 11.700c-1.800-2.400-3.200-3.300-4.900-3.300a3.300 3.300 0 1 0 0 6.600c1.700 0 3.100-.9 4.900-3.300 1.800-2.400 3.200-3.300 4.900-3.300a3.300 3.300 0 1 1 0 6.600c-1.700 0-3.100-.9-4.900-3.300Z" />
    </svg>
  );
}
