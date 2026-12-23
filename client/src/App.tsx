import { NavLink, Route, Routes } from "react-router-dom";
import Dashboard from "./pages/Dashboard";
import Holdings from "./pages/Holdings";
import Companies from "./pages/Companies";
import TradeEvaluator from "./pages/TradeEvaluator";
import Sectors from "./pages/Sectors";
import Watchlist from "./pages/Watchlist";
import Labels from "./pages/Labels";

export default function App() {
  return (
    <>
      <header className="nav">
        <strong>Portfolio Manager</strong>
        <nav>
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/holdings">Holdings</NavLink>
          <NavLink to="/watchlist">Watchlist</NavLink>
          <NavLink to="/evaluator">Trade Evaluator</NavLink>
          <NavLink to="/companies">Companies</NavLink>
          <NavLink to="/sectors">Sectors</NavLink>
          <NavLink to="/labels">Labels</NavLink>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/holdings" element={<Holdings />} />
          <Route path="/watchlist" element={<Watchlist />} />
          <Route path="/evaluator" element={<TradeEvaluator />} />
          <Route path="/companies" element={<Companies />} />
          <Route path="/sectors" element={<Sectors />} />
          <Route path="/labels" element={<Labels />} />
        </Routes>
      </main>
    </>
  );
}
