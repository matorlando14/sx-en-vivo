export default function OverlayLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div
      className="obs-transparent-shell"
      style={{ background: "transparent", overflow: "hidden" }}
    >
      <style>{`
        html, body {
          background: transparent !important;
          background-color: transparent !important;
          overflow: hidden !important;
        }
      `}</style>
      {children}
    </div>
  );
}
