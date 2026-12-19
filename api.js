const r = require('express').Router(), jwt = require('jsonwebtoken'), bcrypt = require('bcryptjs'), multer = require('multer');
const crypto = require('crypto'), path = require('path');
const { User, Job, Resume, Application: App, Notification: Note } = require('./models');
const fail = (s, m) => Object.assign(new Error(m), { status: s });
const found = d => { if (!d) throw fail(404, 'Not found'); return d; };
const str = (v, n, max = 3000) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw fail(400, n + ' is required'); return v.trim(); };
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const guard = (...roles) => async (req, res, next) => {
  let d; try { d = jwt.verify((req.headers.authorization || '').slice(7), process.env.JWT_SECRET); } catch { throw fail(401, 'Please log in'); }
  req.user = await User.findById(d.id); if (!req.user) throw fail(401, 'Please log in');
  if (roles.length && !roles.includes(req.user.role)) throw fail(403, 'Not allowed'); next();
};
const sign = u => ({ token: jwt.sign({ id: u.id }, process.env.JWT_SECRET, { expiresIn: '8h' }),
  user: { id: u.id, name: u.name, email: u.email, role: u.role, company: u.company } });
// ---- auth
r.post('/auth/register', async (req, res) => {
  const b = req.body, role = b.role === 'employer' ? 'employer' : 'candidate', email = str(b.email, 'Email', 120), pw = str(b.password, 'Password', 100);
  if (!/^\S+@\S+\.\S+$/.test(email)) throw fail(400, 'Enter a valid email'); if (pw.length < 8) throw fail(400, 'Password needs 8+ characters');
  res.status(201).json(sign(await User.create({ name: str(b.name, 'Name', 80), email, password: await bcrypt.hash(pw, 12),
    role, company: role === 'employer' ? str(b.company, 'Company', 80) : undefined })));
});
r.post('/auth/login', async (req, res) => {
  const u = await User.findOne({ email: str(req.body.email, 'Email').toLowerCase() }).select('+password');
  if (!u || !await bcrypt.compare(str(req.body.password, 'Password'), u.password)) throw fail(401, 'Wrong email or password');
  res.json(sign(u));
});
// ---- jobs (public search)
r.get('/jobs', async (req, res) => {
  const q = req.query, f = { open: true };
  if (q.q) { const x = new RegExp(esc(q.q), 'i'); f.$or = [{ title: x }, { company: x }, { skills: x }]; }
  if (q.location) f.location = new RegExp(esc(q.location), 'i');
  if (q.type) f.type = String(q.type);
  if (q.minSalary) f.salary = { $gte: Number(q.minSalary) || 0 };
  res.json(await Job.find(f).sort('-createdAt').limit(100));
});
r.get('/jobs/:id', async (req, res) => res.json(found(await Job.findById(req.params.id))));
// ---- employer
r.post('/jobs', guard('employer'), async (req, res) => { const b = req.body;
  res.status(201).json(await Job.create({ title: str(b.title, 'Title', 120), company: req.user.company, location: str(b.location, 'Location', 80),
    type: b.type, salary: Number(b.salary) || 0, description: str(b.description, 'Description'), employer: req.user.id,
    skills: String(b.skills || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 15) })); });
r.get('/my/jobs', guard('employer'), async (req, res) => {
  const jobs = await Job.find({ employer: req.user.id }).sort('-createdAt').lean();
  const c = await App.aggregate([{ $match: { job: { $in: jobs.map(j => j._id) } } }, { $group: { _id: '$job', n: { $sum: 1 } } }]);
  res.json(jobs.map(j => ({ ...j, applicants: c.find(x => String(x._id) === String(j._id))?.n || 0 })));
});
r.patch('/jobs/:id/toggle', guard('employer'), async (req, res) => {
  const j = found(await Job.findOne({ _id: req.params.id, employer: req.user.id })); j.open = !j.open; res.json(await j.save()); });
r.get('/jobs/:id/applications', guard('employer'), async (req, res) => {
  found(await Job.findOne({ _id: req.params.id, employer: req.user.id }));
  res.json(await App.find({ job: req.params.id }).sort('-createdAt').populate('candidate', 'name email').populate('resume', 'name')); });
r.patch('/applications/:id/status', guard('employer'), async (req, res) => {
  const a = found(await App.findById(req.params.id).populate('job'));
  if (String(a.job.employer) !== req.user.id) throw fail(403, 'Not allowed');
  if (!['applied', 'reviewing', 'shortlisted', 'rejected', 'hired'].includes(req.body.status)) throw fail(400, 'Invalid status');
  a.status = req.body.status; await a.save();
  await Note.create({ user: a.candidate, message: `Your application for ${a.job.title} is now ${a.status}` }); res.json(a); });
// ---- candidate: resumes and applications
const ok = { 'application/pdf': '.pdf', 'application/msword': '.doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx' };
const up = multer({ limits: { fileSize: 2e6 }, storage: multer.diskStorage({ destination: 'uploads', filename: (q, f, cb) => cb(null, crypto.randomUUID() + ok[f.mimetype]) }),
  fileFilter: (q, f, cb) => ok[f.mimetype] ? cb(null, true) : cb(fail(400, 'PDF, DOC or DOCX only')) });
r.post('/resumes', guard('candidate'), up.single('resume'), async (req, res) => { if (!req.file) throw fail(400, 'Choose a file');
  res.status(201).json(await Resume.create({ user: req.user.id, file: req.file.filename, name: req.file.originalname.slice(0, 100) })); });
r.get('/resumes/mine', guard('candidate'), async (req, res) => res.json(await Resume.find({ user: req.user.id }).sort('-createdAt')));
r.get('/resumes/:id/file', guard(), async (req, res) => {
  const x = found(await Resume.findById(req.params.id)), mine = String(x.user) === req.user.id;
  const seen = req.user.role === 'admin' || (req.user.role === 'employer' &&
    await App.exists({ resume: x._id, job: { $in: await Job.find({ employer: req.user.id }).distinct('_id') } }));
  if (!mine && !seen) throw fail(403, 'Not allowed'); res.download(path.resolve('uploads', x.file), x.name); });
r.post('/jobs/:id/apply', guard('candidate'), async (req, res) => {
  const job = found(await Job.findOne({ _id: req.params.id, open: true })), resume = found(await Resume.findOne({ _id: req.body.resume, user: req.user.id }));
  const a = await App.create({ job: job._id, candidate: req.user.id, resume: resume._id, note: String(req.body.note || '').slice(0, 1000) });
  await Note.create({ user: job.employer, message: `${req.user.name} applied for ${job.title}` }); res.status(201).json(a); });
r.get('/my/applications', guard('candidate'), async (req, res) =>
  res.json(await App.find({ candidate: req.user.id }).sort('-createdAt').populate('job', 'title company')));
// ---- notifications and admin reports
r.get('/notifications', guard(), async (req, res) => res.json(await Note.find({ user: req.user.id }).sort('-createdAt').limit(30)));
r.post('/notifications/read', guard(), async (req, res) => { await Note.updateMany({ user: req.user.id }, { read: true }); res.status(204).end(); });
r.get('/admin/stats', guard('admin'), async (req, res) => {
  const [users, jobs, applications, byStatus, list] = await Promise.all([User.countDocuments(), Job.countDocuments(), App.countDocuments(),
    App.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]), User.find().sort('-createdAt').limit(50)]);
  res.json({ counts: { users, jobs, applications }, byStatus, users: list }); });
module.exports = r;
