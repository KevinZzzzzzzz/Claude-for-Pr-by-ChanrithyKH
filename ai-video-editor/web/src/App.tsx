import { Route, Routes } from "react-router-dom";
import Dashboard from "./pages/Dashboard";
import Setup from "./pages/Setup";
import Workspace from "./pages/Workspace";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Dashboard />} />
      <Route path="/setup" element={<Setup />} />
      <Route path="/project/:id" element={<Workspace />} />
    </Routes>
  );
}
