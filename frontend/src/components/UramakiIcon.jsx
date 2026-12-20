import React from "react";

// Uramaki visto dall'alto (riso fuori, alga e ripieno dentro), nello stile delle icone lucide.
// Lucide non ha un'icona di sushi: questa accetta le stesse props (size, strokeWidth, className).
const UramakiIcon = ({ size = 24, strokeWidth = 2, className = "", ...rest }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    {...rest}
  >
    <circle cx="12" cy="12" r="10" />
    <circle cx="12" cy="12" r="5.5" />
    <path d="M10 11.5l2-2 2 2-2 3z" />
    <path d="M5 8.5h.01M7.5 5.2h.01M16.5 5.2h.01M19 8.5h.01M19.2 14.5h.01M16 18.8h.01M8 18.8h.01M4.8 14.5h.01" />
  </svg>
);

export default UramakiIcon;
