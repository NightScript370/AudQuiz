import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import "@fontsource/jetbrains-mono/800.css";
import "./styles.css";
import Home from "./pages/Home";
import Create from "./pages/Create";
import Editor from "./pages/Editor";
import HostSelect from "./pages/HostSelect";
import HostGame from "./pages/HostGame";
import Admin from "./pages/Admin";
import Play from "./pages/Play";
import HostTeamsWindow from "./pages/HostTeamsWindow";
import { Terms, Privacy, Copyright, Accessibility } from "./pages/Legal";
import RightsDialog from "./components/RightsDialog";
import { ReportsList, ReportPage } from "./pages/Reports";
import { startMonitoring } from "./monitoring";
import { startReveal } from "./reveal";

void startMonitoring();
startReveal();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/create" element={<Create />} />
        <Route path="/edit/:id" element={<Editor />} />
        <Route path="/host" element={<HostSelect />} />
        <Route path="/host/:id" element={<HostGame />} />
        <Route path="/host-teams" element={<HostTeamsWindow />} />
        <Route path="/play" element={<Play />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/reports" element={<ReportsList />} />
        <Route path="/reports/:id" element={<ReportPage />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/copyright" element={<Copyright />} />
        <Route path="/accessibility" element={<Accessibility />} />
        <Route path="*" element={<Home />} />
      </Routes>
      <RightsDialog />
    </BrowserRouter>
  </StrictMode>,
);
