const paths = {
  menu: 'M4 5h16v14H4zM10 5v14M6.5 9h1m-1 3h1',
  add: 'M12 4v16M4 12h16',
  minus: 'M6 12h12',
  close: 'M5 12 12 5l7 7-7 7zM10 10l4 4m0-4-4 4',
  check: 'M5 8l7-4 7 4v8l-7 4-7-4zM9 12l2 2 4-4',
  alert: 'M12 3l9 9-9 9-9-9zM12 8v5m0 3h.01',
  pending: 'M5 5h14M5 19h14M7 5v2l5 5-5 5v2M17 5v2l-5 5 5 5v2',
  attach: 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h4',
  expand: 'M8 9l4 4 4-4M12 13v4',
  collapse: 'M8 15l4-4 4 4M12 11V7',
  edit: 'M5 16l9-9 4 4-9 9H5zM14 7l2-2 4 4-2 2M13 20h7',
  trash: 'M5 6h14l-1 13-2 2H8l-2-2zM4 6h16M9 6V3h6v3m-5 4v7m4-7v7',
};

export default function Icon({ name }) {
  return (
    <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
