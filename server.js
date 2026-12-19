const fs = require('fs'), path = require('path'), crypto = require('crypto'), express = require('express'), helmet = require('helmet');
const mongoose = require('mongoose'), bcrypt = require('bcryptjs');
fs.mkdirSync('uploads', { recursive: true }); fs.mkdirSync('data', { recursive: true });
if (!process.env.JWT_SECRET) { const f = 'data/jwt.secret';
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('hex')); process.env.JWT_SECRET = fs.readFileSync(f, 'utf8'); }
async function seed() {
  const { User, Job } = require('./models'); if (await User.exists({})) return;
  const h = p => bcrypt.hash(p, 12);
  await User.create([{ name: 'Admin', email: 'admin@kashmirinova.pk', password: await h('Admin@12345'), role: 'admin' },
    { name: 'Demo Candidate', email: 'candidate@demo.pk', password: await h('Candidate@123') }]);
  const e = await User.create({ name: 'Ayesha Khan', email: 'hr@novatech.pk', password: await h('Employer@123'), role: 'employer', company: 'Nova Tech Karachi' });
  await Job.create([['Junior Node.js Developer', 'Karachi', 'Full-time', 90000, 'Build REST APIs with Express and MongoDB.', ['Node.js', 'MongoDB']],
    ['React Frontend Intern', 'Lahore', 'Internship', 40000, 'Create responsive interfaces with React and Tailwind.', ['React', 'CSS']],
    ['UI/UX Designer', 'Remote', 'Remote', 120000, 'Design clean, modern product experiences in Figma.', ['Figma', 'Research']],
    ['QA Engineer', 'Islamabad', 'Contract', 100000, 'Write test plans and automated tests with Jest.', ['Jest', 'Testing']],
    ['Data Analyst', 'Karachi', 'Part-time', 70000, 'Turn business data into dashboards and insights.', ['SQL', 'Excel']]]
    .map(([title, location, type, salary, description, skills]) => ({ title, location, type, salary, description, skills, company: e.company, employer: e._id })));
  console.log('First run: demo data created.');
}
(async () => {
  let uri = process.env.MONGO_URI;
  if (!uri) { const { MongoMemoryServer } = require('mongodb-memory-server'); fs.mkdirSync('data/db', { recursive: true });
    const m = await MongoMemoryServer.create({ instance: { launchTimeout: 120000, port: 27019, dbPath: path.resolve('data/db'), storageEngine: 'wiredTiger' } }); uri = m.getUri('kashmirinova'); }
  await mongoose.connect(uri); await seed();
  const app = express();
  app.use(helmet({ contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), 'upgrade-insecure-requests': null } } }));
  app.use(express.json(), express.static('public'));
  app.use('/api', require('./api'));
  app.use((e, q, s, n) => { const st = e.status || (e.code === 11000 ? 409 : ['ValidationError', 'CastError', 'MulterError'].includes(e.name) ? 400 : 500);
    if (st === 500) console.error(e);
    s.status(st).json({ message: st === 500 ? 'Server error' : e.code === 11000 ? 'Already exists (maybe you already applied)' : e.message }); });
  app.listen(process.env.PORT || 5000, () => console.log('KashmiriNova running on http://localhost:5000'));
})().catch(e => { console.error(e.message); process.exit(1); });
