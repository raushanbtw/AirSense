import { useState } from "react";
import { LogIn, Eye, EyeOff } from "lucide-react";

function SignInForm({ onSignIn, loading }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [problem, setProblem] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setProblem(null);

    if (email.trim() === "" || password === "") {
      setProblem("Enter your email and password.");
      return;
    }

    const result = await onSignIn(email.trim(), password);
    if (result) setProblem(result);
  };

  return (
    <form className="card tint-teal pf-signin" onSubmit={submit}>
      <label className="pf-field">
        Email you registered with
        <input
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>

      <label className="pf-field">
        Password
        <div className="pw-wrap">
          <input
            type={show ? "text" : "password"}
            placeholder="Your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="pw-eye"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
          >
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </label>

      {problem && <p className="error">{problem}</p>}

      <button type="submit" disabled={loading}>
        <LogIn size={16} />
        Sign in
      </button>
    </form>
  );
}

export default SignInForm;