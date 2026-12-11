import { Cloud } from "lucide-react";

// Picks up src/assets/logo.(png|jpg|jpeg|webp|svg)  -> dark mode
// and        src/assets/light.(png|jpg|jpeg|webp|svg) -> light mode
const first = (files) => Object.values(files)[0] || null;

const darkLogo = first(
  import.meta.glob("../assets/logo.{png,jpg,jpeg,webp,svg}", { eager: true, import: "default" })
);
const lightLogo = first(
  import.meta.glob("../assets/light.{png,jpg,jpeg,webp,svg}", { eager: true, import: "default" })
);

function Logo({ className = "brand-logo" }) {
  const dark = darkLogo || lightLogo;
  const light = lightLogo || darkLogo;

  if (!dark) {
    return (
      <span className="logo-fallback">
        <Cloud size={26} />
        <strong>AirSense</strong>
      </span>
    );
  }

  return (
    <>
      <img src={light} alt="AirSense" className={`${className} logo-light`} />
      <img src={dark} alt="AirSense" className={`${className} logo-dark`} />
    </>
  );
}

export default Logo;