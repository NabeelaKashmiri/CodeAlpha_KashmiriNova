const { Schema, model } = require('mongoose');
const S = { type: String, required: true, trim: true }, t = d => new Schema(d, { timestamps: true });
const ref = r => ({ type: Schema.Types.ObjectId, ref: r, required: true });
exports.User = model('User', t({ name: S, email: { ...S, unique: true, lowercase: true }, password: { ...S, select: false },
  role: { type: String, enum: ['candidate', 'employer', 'admin'], default: 'candidate' }, company: String }));
exports.Job = model('Job', t({ title: S, company: S, location: S, description: S, skills: [String], employer: ref('User'),
  type: { type: String, enum: ['Full-time', 'Part-time', 'Contract', 'Internship', 'Remote'], required: true },
  salary: { type: Number, min: 0, default: 0 }, open: { type: Boolean, default: true } }));
exports.Resume = model('Resume', t({ user: ref('User'), file: S, name: S }));
const app = t({ job: ref('Job'), candidate: ref('User'), resume: ref('Resume'), note: String,
  status: { type: String, enum: ['applied', 'reviewing', 'shortlisted', 'rejected', 'hired'], default: 'applied' } });
app.index({ job: 1, candidate: 1 }, { unique: true }); // one application per job
exports.Application = model('Application', app);
exports.Notification = model('Notification', t({ user: ref('User'), message: S, read: { type: Boolean, default: false } }));
