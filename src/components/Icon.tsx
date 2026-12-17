const paths = {
  settings:
    "m9.5 4 .7-2h3.6l.7 2 2.3 1.3 2-.4 1.9 3.2-1.5 1.6v4.6l1.5 1.6-1.9 3.2-2-.4-2.3 1.3-.7 2h-3.6l-.7-2-2.3-1.3-2 .4-1.9-3.2 1.5-1.6V9.7L3.3 8.1l1.9-3.2 2 .4Z M15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0Z",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6M8 12h8M8 16h5",
  result:
    "M10 4c1.4 6.6 2.4 7.6 9 9-6.6 1.4-7.6 2.4-9 9-1.4-6.6-2.4-7.6-9-9 6.6-1.4 7.6-2.4 9-9ZM19 2v6m-3-3h6",
  example: "M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1Zm0 0v14",
  upload: "M12 16V3m-5 5 5-5 5 5M3 14v5q0 2 2 2h14q2 0 2-2v-5",
  copy: "M9 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2ZM16 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2",
  clear: "M3 6h18M9 6V3h6v3M5 6l1.2 14q.1 1 1 1h9.6q.9 0 1-1L19 6M10 10v7m4-7v7",
  search: "M17.5 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5.5 5.5M7 10.5h7",
  school: "M2 9l10-5 10 5-10 5Zm4 2v6q6 5 12 0v-6m4-2v7",
  tune: "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  bolt: "M13.8 2 4 14h7l-.8 8L20 10h-7Z",
  edit: "m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1ZM14 6l4 4",
  check: "M4 12l5 5L20 6",
  download: "M12 3v13m-5-5 5 5 5-5M3 16v3q0 2 2 2h14q2 0 2-2v-3",
  history: "M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2",
};

export function Icon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
