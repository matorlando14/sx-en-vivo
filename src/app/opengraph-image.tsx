import { ImageResponse } from "next/og";

export const alt = "SX En Vivo — Sangrexeneize";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 68px",
          background:
            "linear-gradient(135deg, #050E1E 0%, #071327 52%, #0D1F3C 100%)",
          color: "#F8FAFC",
          position: "relative",
          fontFamily: "sans-serif",
        }}
      >
        {/* Franja dorada superior */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: "12px",
            background: "linear-gradient(90deg, #F5B800 0%, #FFD54F 50%, #F5B800 100%)",
          }}
        />

        {/* Cabecera: Emblema SX + Badge EN VIVO */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "20px",
            }}
          >
            <div
              style={{
                width: "84px",
                height: "84px",
                borderRadius: "42px",
                background: "#071327",
                border: "4px solid #F5B800",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "3px",
                  marginBottom: "3px",
                }}
              >
                {[0, 1, 2].map((i) => (
                  <svg
                    key={i}
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="#F5B800"
                  >
                    <polygon points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26" />
                  </svg>
                ))}
              </div>
              <div
                style={{
                  fontSize: "30px",
                  fontWeight: 900,
                  color: "#F5B800",
                  letterSpacing: "1px",
                  lineHeight: 1,
                }}
              >
                SX
              </div>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
              }}
            >
              <div
                style={{
                  fontSize: "20px",
                  fontWeight: 700,
                  color: "#94A3B8",
                  letterSpacing: "3px",
                  textTransform: "uppercase",
                }}
              >
                SANGREXENEIZE
              </div>
              <div
                style={{
                  fontSize: "26px",
                  fontWeight: 800,
                  color: "#F5B800",
                  letterSpacing: "1px",
                }}
              >
                @sangrexeneize
              </div>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "12px 24px",
              borderRadius: "999px",
              border: "2px solid rgba(245, 184, 0, 0.45)",
              background: "rgba(13, 31, 60, 0.9)",
            }}
          >
            <div
              style={{
                width: "14px",
                height: "14px",
                borderRadius: "7px",
                background: "#EF4444",
              }}
            />
            <div
              style={{
                fontSize: "20px",
                fontWeight: 800,
                color: "#F8FAFC",
                letterSpacing: "2px",
              }}
            >
              EN VIVO
            </div>
          </div>
        </div>

        {/* Bloque central: Título y subtítulo */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              gap: "22px",
              fontSize: "112px",
              fontWeight: 900,
              lineHeight: 1,
              letterSpacing: "-2px",
            }}
          >
            <span style={{ color: "#F8FAFC" }}>SX</span>
            <span style={{ color: "#F5B800" }}>EN VIVO</span>
          </div>

          <div
            style={{
              width: "140px",
              height: "6px",
              borderRadius: "3px",
              background: "#F5B800",
            }}
          />

          <div
            style={{
              fontSize: "34px",
              fontWeight: 600,
              color: "#E2E8F0",
              lineHeight: 1.3,
              maxWidth: "1000px",
            }}
          >
            La Línea Bostera · 1×1 en Vivo · Segunda pantalla del stream
          </div>
        </div>

        {/* Pie: Etiquetas de producto */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "14px",
            }}
          >
            <div
              style={{
                display: "flex",
                padding: "10px 20px",
                borderRadius: "12px",
                border: "2px solid #1E3A5F",
                background: "#0D1F3C",
                color: "#F5B800",
                fontSize: "18px",
                fontWeight: 800,
                letterSpacing: "1.5px",
              }}
            >
              LA LÍNEA BOSTERA
            </div>
            <div
              style={{
                display: "flex",
                padding: "10px 20px",
                borderRadius: "12px",
                border: "2px solid #1E3A5F",
                background: "#0D1F3C",
                color: "#F8FAFC",
                fontSize: "18px",
                fontWeight: 800,
                letterSpacing: "1.5px",
              }}
            >
              1×1 EN VIVO
            </div>
            <div
              style={{
                display: "flex",
                padding: "10px 20px",
                borderRadius: "12px",
                border: "2px solid #1E3A5F",
                background: "#0D1F3C",
                color: "#94A3B8",
                fontSize: "18px",
                fontWeight: 800,
                letterSpacing: "1.5px",
              }}
            >
              BOCA JUNIORS
            </div>
          </div>

          <div
            style={{
              fontSize: "20px",
              fontWeight: 700,
              color: "#F5B800",
              letterSpacing: "1px",
            }}
          >
            sx-en-vivo.vercel.app
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
