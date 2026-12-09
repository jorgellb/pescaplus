import type { NextConfig } from "next";
import fusion from "./lib/productos-fusionados.json";
import retiro from "./lib/productos-retirados.json";

// Content-Security-Policy tuned to what the storefront actually needs:
// same-origin everything, inline styles/scripts (Next runtime + JSON-LD, no
// external JS is ever loaded), and images from self/data/blob/https (product
// photos are proxied to same-origin, OG/icons are same-origin).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // La carta náutica pide teselas a estos orígenes; MapLibre las carga por
  // fetch, así que con connect-src 'self' quedaría en blanco sin decir por qué.
  // ows.* es el WMS de las isóbatas; rest.* (la sonda de un punto) no aparece
  // porque se consulta desde el servidor, no desde el navegador.
  "connect-src 'self' https://tile.openstreetmap.org https://tiles.openseamap.org https://tiles.emodnet-bathymetry.eu https://ows.emodnet-bathymetry.eu https://ows.emodnet-seabedhabitats.eu",
  // MapLibre crea su worker desde un blob.
  "worker-src 'self' blob:",
  // El mapa de viento/oleaje en vivo de la ficha de zona es un iframe de Windy.
  "frame-src https://embed.windy.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

const nextConfig: NextConfig = {
  // Don't advertise the framework/version.
  poweredByHeader: false,
  /**
   * Salida autocontenida, para poder empaquetar el sitio en un contenedor.
   *
   * Next copia en `.next/standalone` solo el servidor y las dependencias que
   * realmente usa, así que la imagen no arrastra los `node_modules` enteros
   * (cientos de MB). Necesario para desplegar fuera de Vercel — en nuestro caso
   * OCI con Coolify, después de que el cupo de CPU medida de Vercel tumbara el
   * despliegue.
   *
   * OJO: `public/` y `.next/static` NO entran en standalone; hay que copiarlos
   * a mano en el Dockerfile o el sitio arranca sin estilos ni imágenes.
   */
  output: "standalone",
  /**
   * Lo que el servidor NUNCA lee, fuera de .next/standalone.
   *
   * lib/photos.ts toca en tiempo de ejecución la carpeta de fotos de los
   * usuarios (un volumen), y con una ruta que no se conoce al compilar el
   * rastreo de ficheros mete el proyecto entero en el paquete del servidor:
   * 300 MB en local, con android/, las copias de seguridad de copias/ y las
   * pruebas. En producción copias/ y android/ no llegan (.gitignore y
   * .dockerignore), pero el resto sí. public/ lo copia el Dockerfile aparte.
   */
  outputFileTracingExcludes: {
    "/*": [
      "./android/**/*",
      "./ios/**/*",
      "./resources/**/*",
      "./copias/**/*",
      "./.datos/**/*",
      "./tests/**/*",
      "./scripts/**/*",
      "./public/**/*",
    ],
  },
  // Pin the workspace root to this app so the extra lockfile in the parent
  // directory doesn't confuse Turbopack's root inference during build.
  turbopack: {
    root: __dirname,
  },
  images: {
    // Optimize product images from the AliExpress CDNs (and legacy Unsplash).
    remotePatterns: [
      { protocol: "https", hostname: "*.aliexpress-media.com" },
      { protocol: "https", hostname: "**.alicdn.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
    formats: ["image/avif", "image/webp"],
    /*
     * Un año, en vez de las 4 horas que trae Next por defecto.
     *
     * Codificar un AVIF cuesta ~2 s por foto en este servidor, y con varias a la
     * vez se estorban (8 en paralelo pasan de 2,0 s a 4,4-5,5 s cada una). Con el
     * valor por defecto —se ve en la cabecera `cache-control: max-age=14400`— esa
     * factura se volvía a pagar cada 4 horas: el primer visitante de cada tramo
     * se comía la espera entera. Y las fotos de peces no cambian nunca.
     *
     * OJO al sustituir una foto: al clavarse por URL, reemplazar el fichero sin
     * cambiarle el nombre deja la versión vieja servida hasta un año. Si cambias
     * una imagen, cámbiale también el nombre.
     *
     * Esto NO sobrevive a un despliegue: la caché vive en `.next/cache/images`,
     * dentro del contenedor, así que cada despliegue la borra y la primera visita
     * vuelve a generarlo todo. Para que persista hace falta montar un volumen en
     * esa ruta desde Coolify — está anotado en DESPLIEGUE.md.
     */
    minimumCacheTTL: 31536000,
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  /**
   * Fichas fusionadas: el duplicado que se borra lleva a la ficha que se queda.
   *
   * Va aquí y no en la página porque aquí sale un 308 de verdad, antes de
   * pintar nada: una redirección lanzada desde una página que se pinta en
   * streaming acaba como una etiqueta meta con estado 200. Así
   * Google pasa lo indexado a la ficha buena y los favoritos guardados siguen
   * funcionando. La salida a la tienda (/go/) es temporal: no se cachea.
   */
  async redirects() {
    const retirados: Record<string, string> = retiro.retirados;
    /*
     * Fichas retiradas (el artículo ya no existe en la tienda): llevan a su
     * tipo. Es un 308 y no un 404 porque quien llega desde Google o desde sus
     * favoritos busca ESO, y en su tipo están las alternativas; Google lo trata
     * como una baja igualmente. Lo rellena scripts/productos-muertos.mjs.
     */
    const deRetirados = Object.entries(retirados).flatMap(([id, a]) => [
      { source: `/products/${id}`, destination: a, permanent: true },
      { source: `/go/${id}`, destination: a, permanent: false },
    ]);
    // Una fusionada cuya ficha buena se ha retirado va directa al final, sin dos saltos.
    const deFusionados = Object.entries(fusion.fusionados).flatMap(([de, a]) => [
      { source: `/products/${de}`, destination: retirados[a] ?? `/products/${a}`, permanent: true },
      { source: `/go/${de}`, destination: retirados[a] ?? `/go/${a}`, permanent: false },
    ]);
    return [...deRetirados, ...deFusionados];
  },
};

export default nextConfig;
