import { NavLink, Route, Routes } from "react-router-dom";

const NAV = [
  { to: "/", label: "Overview" },
  { to: "/projects", label: "Projects" },
  { to: "/timeline", label: "Timeline" },
  { to: "/graph", label: "Graph" },
  { to: "/log", label: "Work log" },
  { to: "/github", label: "GitHub" },
];

function Placeholder({ title }: { title: string }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        <p>Coming soon.</p>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/orbit.svg" alt="" />
          <b>ORBIT</b>
          <small>v0.1</small>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"}>
              {n.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="main">
        <header className="topbar" />
        <div className="content">
          <Routes>
            {NAV.map((n) => (
              <Route key={n.to} path={n.to} element={<Placeholder title={n.label} />} />
            ))}
          </Routes>
        </div>
      </main>
    </div>
  );
}
