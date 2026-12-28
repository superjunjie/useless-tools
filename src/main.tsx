import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installAndroidInsetListeners } from "./lib/android";
import "./styles.css";

installAndroidInsetListeners();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
