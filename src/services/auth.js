const USERS = "pharmaSenseUsers";
const SESSION = "pharmaSenseSession";
const demos = [
  { fullName: "Altaf Khan", email: "altaf@user.com", password: "123456" },
  { fullName: "Priya Sharma", email: "priya@user.com", password: "123456" },
  { fullName: "Rahul Verma", email: "rahul@user.com", password: "123456" },
];
const read = (key) => JSON.parse(localStorage.getItem(key) || "[]");
export function users() {
  const saved = read(USERS);
  const all = [
    ...saved,
    ...demos.filter((d) => !saved.some((u) => u.email === d.email)),
  ];
  if (all.length !== saved.length)
    localStorage.setItem(USERS, JSON.stringify(all));
  return all;
}
export function session() {
  return JSON.parse(localStorage.getItem(SESSION) || "null");
}
export function login(email, password) {
  const user = users().find(
    (u) => u.email === email.trim().toLowerCase() && u.password === password,
  );
  if (!user) return null;
  const value = { fullName: user.fullName, email: user.email };
  localStorage.setItem(SESSION, JSON.stringify(value));
  return value;
}
export function register(data) {
  const email = data.email.trim().toLowerCase();
  if (data.password.length < 6)
    return "Use a password with at least 6 characters.";
  if (data.password !== data.confirmPassword) return "Passwords do not match.";
  if (users().some((u) => u.email === email))
    return "An account already exists for this email.";
  localStorage.setItem(
    USERS,
    JSON.stringify([
      ...users(),
      {
        fullName: data.fullName.trim(),
        email,
        password: data.password,
        phone: data.phone,
      },
    ]),
  );
  return null;
}
export function logout() {
  localStorage.removeItem(SESSION);
}
export function identity(user = session()) {
  const fullName = user?.fullName || "User";
  return {
    fullName,
    firstName: fullName.split(" ")[0],
    initials: fullName
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join(""),
  };
}
