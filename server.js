const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const { v4: uuid } = require('uuid');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({ secret: process.env.SESSION_SECRET || 'library-legends-secret', resave: false, saveUninitialized: false }));

function ensureDataDir(){ if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive:true}); }
function file(name){ return path.join(DATA_DIR, name + '.json'); }
function read(name){ ensureDataDir(); const p=file(name); if(!fs.existsSync(p)) return []; return JSON.parse(fs.readFileSync(p,'utf8') || '[]'); }
function write(name,data){ ensureDataDir(); fs.writeFileSync(file(name), JSON.stringify(data,null,2)); }
function hash(p){ return bcrypt.hashSync(p, 10); }
function check(p,h){ return bcrypt.compareSync(p,h); }
function maskTc(tc){ return String(tc||'').replace(/(\d{3})\d{5}(\d{3})/, '$1*****$2'); }
function levelFromPoints(points){ if(points>=2000) return 12; if(points>=1000) return 8; if(points>=500) return 5; if(points>=250) return 3; if(points>=100) return 2; return 1; }
function currentUser(req){ return req.session.user || null; }
function requireLogin(req,res,next){ if(!req.session.user) return res.redirect('/login'); next(); }
function requireRole(...roles){ return (req,res,next)=>{ if(!req.session.user) return res.redirect('/login'); if(!roles.includes(req.session.user.role)) return res.status(403).render('error',{title:'Yetkisiz',message:'Bu sayfa için yetkiniz yok.',user:currentUser(req)}); next();}; }
function appLocals(req){ return { user: currentUser(req), maskTc }; }
function userLibrary(req){ const libraries=read('libraries'); return libraries.find(l=>l.id===req.session.user.libraryId); }
function collectionFor(userId){ return read('collections').filter(c=>c.userId===userId); }
function hasSpecialBook(userId, bookId){ return read('loans').some(l=>l.userId===userId && l.bookId===bookId); }
function eligible(user, card){
  const remainingBooks = Math.max(0, card.requiredBooks - (user.totalBooks||0));
  const remainingPoints = Math.max(0, card.requiredPoints - (user.points||0));
  const remainingLevel = Math.max(0, card.requiredLevel - (user.level||1));
  const missingBooks = (card.requiredSpecialBookIds||[]).filter(bid=>!hasSpecialBook(user.id,bid));
  return { ok: remainingBooks===0 && remainingPoints===0 && remainingLevel===0 && missingBooks.length===0, remainingBooks, remainingPoints, remainingLevel, missingBooks };
}
function unlockCardsFor(userId){
  const users=read('users'), cards=read('cards'), collections=read('collections'), notifs=read('notifications');
  const u=users.find(x=>x.id===userId); if(!u) return [];
  let unlocked=[];
  cards.filter(c=>c.status==='approved').forEach(card=>{
    const exists=collections.some(c=>c.userId===u.id && c.cardId===card.id);
    if(!exists && eligible(u,card).ok){
      collections.push({id:uuid(), userId:u.id, cardId:card.id, openedAt:new Date().toISOString()});
      notifs.push({id:uuid(), userId:u.id, text:`${card.title} kartı açıldı!`, createdAt:new Date().toISOString(), read:false});
      unlocked.push(card);
    }
  });
  write('collections', collections); write('notifications', notifs);
  return unlocked;
}

function seed(){
  ensureDataDir();
  if(fs.existsSync(file('users'))) return;
  const libraries=[
    {id:'adiyaman-il', name:'Adıyaman İl Halk Kütüphanesi', city:'Adıyaman', district:'Merkez', slug:'adiyaman-il', banner:'Bilginin merkezi', logo:'📚'},
    {id:'gerger', name:'Gerger İlçe Halk Kütüphanesi', city:'Adıyaman', district:'Gerger', slug:'gerger', banner:'Kral Samos’un izinde okuma yolculuğu', logo:'👑'},
    {id:'sincik', name:'Sincik İlçe Halk Kütüphanesi', city:'Adıyaman', district:'Sincik', slug:'sincik', banner:'Tümülüslerden köprülere kültür kartları', logo:'🗿'},
    {id:'kahta', name:'Kahta İlçe Halk Kütüphanesi', city:'Adıyaman', district:'Kahta', slug:'kahta', banner:'Nemrut’un gölgesinde efsanevi koleksiyon', logo:'⛰️'},
    {id:'samsat', name:'Samsat İlçe Halk Kütüphanesi', city:'Adıyaman', district:'Samsat', slug:'samsat', banner:'Eski Samsat’ın hafızası', logo:'🏰'},
    {id:'celikhan', name:'Çelikhan İlçe Halk Kütüphanesi', city:'Adıyaman', district:'Çelikhan', slug:'celikhan', banner:'Yüzen Adalar’ın sakin bilgeliği', logo:'🏝️'}
  ];
  const users=[
    {id:'u-admin', name:'Süper Admin', email:'admin@ktb.gov.tr', passwordHash:hash('123456'), role:'SUPER_ADMIN', tc:'00000000000', points:0, level:1, totalBooks:0},
    {id:'u-il', name:'Adıyaman İl Admin', email:'iladmin@ktb.gov.tr', passwordHash:hash('123456'), role:'IL_ADMIN', tc:'11111111111', points:0, level:1, totalBooks:0, city:'Adıyaman', libraryId:'adiyaman-il'},
    {id:'u-gerger', name:'Gerger Kütüphane Admin', email:'gerger@ktb.gov.tr', passwordHash:hash('123456'), role:'LIBRARY_ADMIN', tc:'22222222222', points:0, level:1, totalBooks:0, libraryId:'gerger'},
    {id:'u-sincik', name:'Sincik Kütüphane Admin', email:'sincik@ktb.gov.tr', passwordHash:hash('123456'), role:'LIBRARY_ADMIN', tc:'33333333333', points:0, level:1, totalBooks:0, libraryId:'sincik'},
    {id:'u-kahta', name:'Kahta Kütüphane Admin', email:'kahta@ktb.gov.tr', passwordHash:hash('123456'), role:'LIBRARY_ADMIN', tc:'44444444444', points:0, level:1, totalBooks:0, libraryId:'kahta'},
    {id:'u-samsat', name:'Samsat Kütüphane Admin', email:'samsat@ktb.gov.tr', passwordHash:hash('123456'), role:'LIBRARY_ADMIN', tc:'55555555555', points:0, level:1, totalBooks:0, libraryId:'samsat'},
    {id:'u-celikhan', name:'Çelikhan Kütüphane Admin', email:'celikhan@ktb.gov.tr', passwordHash:hash('123456'), role:'LIBRARY_ADMIN', tc:'66666666666', points:0, level:1, totalBooks:0, libraryId:'celikhan'},
    {id:'u-zeynep', name:'Zeynep Kaya', email:'zeynep@example.com', passwordHash:hash('123456'), role:'USER', tc:'12345678901', points:1150, level:8, totalBooks:220},
    {id:'u-ali', name:'Ali Demir', email:'ali@example.com', passwordHash:hash('123456'), role:'USER', tc:'12345678902', points:90, level:1, totalBooks:18},
    {id:'u-mehmet', name:'Mehmet Yılmaz', email:'mehmet@example.com', passwordHash:hash('123456'), role:'USER', tc:'12345678903', points:420, level:3, totalBooks:75}
  ];
  const books=[
    {id:'b-nemrut', libraryId:'kahta', title:'Nemrut ve Kommagene Tarihi', author:'Demo Yazar', category:'Tarih', point:50, isSpecial:true, description:'Nemrut ve Kommagene mirası üzerine özel kitap.'},
    {id:'b-kommagene', libraryId:'gerger', title:'Kommagene Krallığı', author:'Demo Yazar', category:'Tarih', point:60, isSpecial:true, description:'Kral Samos ve Kommagene bağlantılı özel kitap.'},
    {id:'b-adiyaman', libraryId:'adiyaman-il', title:'Adıyaman Kültür Atlası', author:'Demo Yazar', category:'Kültür', point:35, isSpecial:true, description:'Adıyaman kültürel mirası.'},
    {id:'b-cendere', libraryId:'sincik', title:'Cendere Köprüsü ve Roma Mirası', author:'Demo Yazar', category:'Tarih', point:40, isSpecial:true, description:'Cendere ve bölgesel tarih.'},
    {id:'b-samsat', libraryId:'samsat', title:'Eski Samsat Kalesi', author:'Demo Yazar', category:'Tarih', point:35, isSpecial:true, description:'Samsat kalesi ve hafıza.'},
    {id:'b-celikhan', libraryId:'celikhan', title:'Çelikhan Yüzen Adalar', author:'Demo Yazar', category:'Doğa', point:35, isSpecial:true, description:'Yüzen Adalar üzerine özel eser.'},
    {id:'b-roman', libraryId:'gerger', title:'Gençler İçin Roman Seçkisi', author:'Çeşitli', category:'Roman', point:10, isSpecial:false, description:'Normal ödünç kitabı.'},
    {id:'b-bilim', libraryId:'kahta', title:'Bilim ve Keşif', author:'Çeşitli', category:'Bilim', point:15, isSpecial:false, description:'Normal ödünç kitabı.'}
  ];
  const cards=[
    {id:'c-samos', title:'Kral Samos Kartı', libraryId:'gerger', city:'Adıyaman', district:'Gerger', rarity:'Legendary', element:'Krallık', requiredBooks:200, requiredPoints:1000, requiredLevel:8, requiredSpecialBookIds:['b-kommagene'], power:96, attack:88, defense:90, icon:'👑', frontGradient:'linear-gradient(135deg,#3b0764,#f59e0b)', status:'approved', lore:'Kommagene’nin kayıp mühürlerini taşıyan kral kartı. Sadece sabırlı okuyuculara görünür.'},
    {id:'c-kimil', title:'Kımıl Dağı Kartı', libraryId:'gerger', city:'Adıyaman', district:'Gerger', rarity:'Rare', element:'Dağ', requiredBooks:50, requiredPoints:150, requiredLevel:2, requiredSpecialBookIds:[], power:55, attack:45, defense:70, icon:'⛰️', frontGradient:'linear-gradient(135deg,#14532d,#94a3b8)', status:'approved', lore:'Gerger’in yükseklerinde saklı kalan dağ bilgeliğini temsil eder.'},
    {id:'c-karakus', title:'Karakuş Tümülüsü Kartı', libraryId:'sincik', city:'Adıyaman', district:'Sincik', rarity:'Epic', element:'Tarih', requiredBooks:100, requiredPoints:500, requiredLevel:5, requiredSpecialBookIds:[], power:74, attack:65, defense:78, icon:'🗿', frontGradient:'linear-gradient(135deg,#111827,#b45309)', status:'approved', lore:'Sessiz taşların arasında antik hafızayı koruyan mezar anıtı kartı.'},
    {id:'c-cendere', title:'Cendere Köprüsü Kartı', libraryId:'sincik', city:'Adıyaman', district:'Sincik', rarity:'Legendary', element:'Koruma', requiredBooks:150, requiredPoints:650, requiredLevel:5, requiredSpecialBookIds:['b-cendere'], power:82, attack:60, defense:95, icon:'🌉', frontGradient:'linear-gradient(135deg,#0f172a,#64748b)', status:'approved', lore:'Zamanın akışına direnen taş köprü; dayanıklılık ve hafıza gücü verir.'},
    {id:'c-nemrut', title:'Nemrut Dağı Kartı', libraryId:'kahta', city:'Adıyaman', district:'Kahta', rarity:'Mythic', element:'Ateş', requiredBooks:300, requiredPoints:1500, requiredLevel:8, requiredSpecialBookIds:['b-nemrut'], power:100, attack:98, defense:92, icon:'☀️', frontGradient:'linear-gradient(135deg,#7c2d12,#facc15)', status:'approved', lore:'Güneşin doğuşuyla uyanan efsanevi zirve kartı; koleksiyonun en parlak muhafızı.'},
    {id:'c-arsemia', title:'Arsemia Kartı', libraryId:'kahta', city:'Adıyaman', district:'Kahta', rarity:'Epic', element:'Bilgelik', requiredBooks:100, requiredPoints:450, requiredLevel:3, requiredSpecialBookIds:[], power:72, attack:55, defense:74, icon:'📜', frontGradient:'linear-gradient(135deg,#312e81,#38bdf8)', status:'approved', lore:'Yazıtların ve antik yolların saklı bilgisini açığa çıkarır.'},
    {id:'c-kahta-kalesi', title:'Kahta Kalesi Kartı', libraryId:'kahta', city:'Adıyaman', district:'Kahta', rarity:'Rare', element:'Koruma', requiredBooks:50, requiredPoints:200, requiredLevel:2, requiredSpecialBookIds:[], power:58, attack:48, defense:75, icon:'🏰', frontGradient:'linear-gradient(135deg,#1f2937,#a16207)', status:'approved', lore:'Vadinin üstünde nöbet tutan kadim kale kartı.'},
    {id:'c-samsat', title:'Eski Samsat Kalesi Kartı', libraryId:'samsat', city:'Adıyaman', district:'Samsat', rarity:'Epic', element:'Gölge', requiredBooks:100, requiredPoints:400, requiredLevel:3, requiredSpecialBookIds:['b-samsat'], power:70, attack:68, defense:66, icon:'🌑', frontGradient:'linear-gradient(135deg,#020617,#475569)', status:'approved', lore:'Fırat kıyısındaki eski yerleşimin gölgede kalan hafızasını taşır.'},
    {id:'c-yuzen', title:'Yüzen Adalar Kartı', libraryId:'celikhan', city:'Adıyaman', district:'Çelikhan', rarity:'Rare', element:'Su', requiredBooks:50, requiredPoints:180, requiredLevel:2, requiredSpecialBookIds:['b-celikhan'], power:60, attack:40, defense:72, icon:'🏝️', frontGradient:'linear-gradient(135deg,#0e7490,#22c55e)', status:'approved', lore:'Su üstünde süzülen sakin ama dirençli doğa kartı.'}
  ];
  const loans=[
    {id:uuid(), userId:'u-zeynep', libraryId:'gerger', bookId:'b-kommagene', point:60, qr:'DEMO-ZEYNEP-1', createdAt:new Date().toISOString()},
    {id:uuid(), userId:'u-zeynep', libraryId:'kahta', bookId:'b-nemrut', point:50, qr:'DEMO-ZEYNEP-2', createdAt:new Date().toISOString()},
    {id:uuid(), userId:'u-mehmet', libraryId:'sincik', bookId:'b-cendere', point:40, qr:'DEMO-MEHMET-1', createdAt:new Date().toISOString()}
  ];
  write('libraries', libraries); write('users', users); write('books', books); write('cards', cards); write('loans', loans);
  write('collections', []); write('notifications', []); write('suggestions', []); write('trades', []); write('events', []);
  ['u-zeynep','u-mehmet','u-ali'].forEach(unlockCardsFor);
}
seed();

app.use((req,res,next)=>{ res.locals.flash = req.session.flash; delete req.session.flash; next(); });
function flash(req,msg,type='ok'){ req.session.flash={msg,type}; }

app.get('/', (req,res)=>{ const cards=read('cards').filter(c=>c.status==='approved'); const libraries=read('libraries'); const users=read('users').filter(u=>u.role==='USER').sort((a,b)=>(b.points||0)-(a.points||0)); res.render('home',{...appLocals(req),cards,libraries,leaders:users.slice(0,5),eligible}); });
app.get('/login',(req,res)=>res.render('login',{...appLocals(req)}));
app.post('/login',(req,res)=>{ const users=read('users'); const u=users.find(x=>x.email.toLowerCase()===(req.body.email||'').toLowerCase()); if(!u||!check(req.body.password||'',u.passwordHash)){ flash(req,'Hatalı kullanıcı adı veya şifre','bad'); return res.redirect('/login'); } req.session.user={id:u.id,name:u.name,email:u.email,role:u.role,libraryId:u.libraryId,city:u.city}; res.redirect('/dashboard'); });
app.get('/logout',(req,res)=>req.session.destroy(()=>res.redirect('/')));
app.get('/dashboard',requireLogin,(req,res)=>{ const role=req.session.user.role; if(role==='SUPER_ADMIN') return res.redirect('/admin'); if(role==='IL_ADMIN') return res.redirect('/il-admin'); if(role==='LIBRARY_ADMIN') return res.redirect('/library-admin'); return res.redirect('/user-panel'); });

app.get('/cards',(req,res)=>{ const users=read('users'); const me=currentUser(req) ? users.find(u=>u.id===currentUser(req).id) : null; const cards=read('cards').filter(c=>c.status==='approved'); const books=read('books'); const collections=me?collectionFor(me.id):[]; res.render('cards',{...appLocals(req),cards,books,me,collections,eligible}); });
app.get('/libraries',(req,res)=>res.render('libraries',{...appLocals(req),libraries:read('libraries')}));
app.get('/library/:slug',(req,res)=>{ const lib=read('libraries').find(l=>l.slug===req.params.slug); if(!lib) return res.status(404).render('error',{...appLocals(req),title:'Bulunamadı',message:'Kütüphane bulunamadı.'}); const cards=read('cards').filter(c=>c.libraryId===lib.id&&c.status==='approved'); const books=read('books').filter(b=>b.libraryId===lib.id); const loans=read('loans').filter(l=>l.libraryId===lib.id); const users=read('users').filter(u=>u.role==='USER').sort((a,b)=>(b.points||0)-(a.points||0)); res.render('library',{...appLocals(req),lib,cards,books,loans,leaders:users.slice(0,5)}); });
app.get('/leaderboard',(req,res)=>{ const users=read('users').filter(u=>u.role==='USER').sort((a,b)=>(b.points||0)-(a.points||0)); res.render('leaderboard',{...appLocals(req),users}); });
app.get('/privacy',(req,res)=>res.render('privacy',{...appLocals(req)}));
app.get('/ifla100',(req,res)=>res.render('ifla',{...appLocals(req),cards:read('cards'),libraries:read('libraries')}));

app.get('/user-panel',requireRole('USER'),(req,res)=>{ const users=read('users'), cards=read('cards').filter(c=>c.status==='approved'), books=read('books'); const me=users.find(u=>u.id===req.session.user.id); const collections=collectionFor(me.id); const notifs=read('notifications').filter(n=>n.userId===me.id).reverse(); const loans=read('loans').filter(l=>l.userId===me.id).reverse(); res.render('user-panel',{...appLocals(req),me,cards,books,collections,notifs,loans,eligible}); });

app.get('/library-admin',requireRole('LIBRARY_ADMIN'),(req,res)=>{ const lib=userLibrary(req); const books=read('books').filter(b=>b.libraryId===lib.id); const cards=read('cards').filter(c=>c.libraryId===lib.id); const loans=read('loans').filter(l=>l.libraryId===lib.id).reverse(); res.render('library-admin',{...appLocals(req),lib,books,cards,loans,users:read('users')}); });
app.post('/library-admin/books/add',requireRole('LIBRARY_ADMIN'),(req,res)=>{ const lib=userLibrary(req); const books=read('books'); books.push({id:uuid(), libraryId:lib.id, title:req.body.title, author:req.body.author||'Belirtilmedi', category:req.body.category||'Genel', point:Number(req.body.point||10), isSpecial:req.body.isSpecial==='on', description:req.body.description||''}); write('books',books); flash(req,'Kitap eklendi.'); res.redirect('/library-admin'); });
app.post('/library-admin/loan',requireRole('LIBRARY_ADMIN'),async (req,res)=>{ const lib=userLibrary(req); const users=read('users'); const books=read('books'); const user=users.find(u=>u.tc===req.body.tc && u.role==='USER'); const book=books.find(b=>b.id===req.body.bookId && b.libraryId===lib.id); if(!user||!book){ flash(req,'TC veya kitap bulunamadı.','bad'); return res.redirect('/library-admin'); }
  const loans=read('loans'); const recent=loans.filter(l=>l.userId===user.id && Date.now()-new Date(l.createdAt).getTime()<24*60*60*1000); const qr=`LL-${Date.now()}-${Math.floor(Math.random()*9999)}`; loans.push({id:uuid(),userId:user.id,libraryId:lib.id,bookId:book.id,point:book.point,qr,createdAt:new Date().toISOString(), suspicious: recent.length>=5});
  user.totalBooks=(user.totalBooks||0)+1; user.points=(user.points||0)+Number(book.point||0); user.level=levelFromPoints(user.points);
  write('users',users); write('loans',loans);
  const notifs=read('notifications'); notifs.push({id:uuid(),userId:user.id,text:`${lib.name} tarafından ${book.title} ödünç işlendi. +${book.point} puan`,createdAt:new Date().toISOString(),read:false}); if(recent.length>=5) notifs.push({id:uuid(),userId:user.id,text:'Sistem: kısa sürede çok ödünç işlemi işlendi, admin kontrolüne düşebilir.',createdAt:new Date().toISOString(),read:false}); write('notifications',notifs);
  const unlocked=unlockCardsFor(user.id); flash(req,`Ödünç işlendi. ${unlocked.length} yeni kart açıldı.`); res.redirect('/library-admin'); });
app.post('/library-admin/card-suggestions/add',requireRole('LIBRARY_ADMIN'),(req,res)=>{ const lib=userLibrary(req); const suggestions=read('suggestions'); const reqSpecial = Array.isArray(req.body.requiredSpecialBookIds) ? req.body.requiredSpecialBookIds : (req.body.requiredSpecialBookIds?[req.body.requiredSpecialBookIds]:[]); suggestions.push({id:uuid(), libraryId:lib.id, title:req.body.title, rarity:req.body.rarity, element:req.body.element, requiredBooks:Number(req.body.requiredBooks||50), requiredPoints:Number(req.body.requiredPoints||100), requiredLevel:Number(req.body.requiredLevel||1), requiredSpecialBookIds:reqSpecial, power:Number(req.body.power||50), attack:Number(req.body.attack||50), defense:Number(req.body.defense||50), icon:req.body.icon||'✨', lore:req.body.lore||'', status:'pending', ilNote:'', createdAt:new Date().toISOString()}); write('suggestions',suggestions); flash(req,'Kart önerisi admin onayına gönderildi.'); res.redirect('/library-admin'); });

app.get('/admin',requireRole('SUPER_ADMIN'),(req,res)=>{ const users=read('users'), libraries=read('libraries'), cards=read('cards'), suggestions=read('suggestions'), loans=read('loans'); res.render('admin',{...appLocals(req),users,libraries,cards,suggestions,loans}); });
app.post('/admin/suggestions/:id/approve',requireRole('SUPER_ADMIN'),(req,res)=>{ const suggestions=read('suggestions'), cards=read('cards'), libraries=read('libraries'); const s=suggestions.find(x=>x.id===req.params.id); if(!s){ flash(req,'Öneri bulunamadı.','bad'); return res.redirect('/admin'); } const lib=libraries.find(l=>l.id===s.libraryId); const duplicate=cards.some(c=>c.city===lib.city && c.title.toLowerCase()===s.title.toLowerCase()); if(duplicate){ flash(req,'Aynı il içinde aynı kart adı zaten var.','bad'); return res.redirect('/admin'); } cards.push({...s, id:uuid(), city:lib.city, district:lib.district, status:'approved', frontGradient:'linear-gradient(135deg,#1e1b4b,#0f766e)'}); s.status='approved'; write('cards',cards); write('suggestions',suggestions); flash(req,'Kart onaylandı.'); res.redirect('/admin'); });
app.post('/admin/suggestions/:id/reject',requireRole('SUPER_ADMIN'),(req,res)=>{ const suggestions=read('suggestions'); const s=suggestions.find(x=>x.id===req.params.id); if(s) s.status='rejected'; write('suggestions',suggestions); flash(req,'Kart reddedildi.'); res.redirect('/admin'); });
app.get('/il-admin',requireRole('IL_ADMIN'),(req,res)=>{ const libs=read('libraries').filter(l=>l.city==='Adıyaman'); const suggestions=read('suggestions').filter(s=>libs.some(l=>l.id===s.libraryId)); res.render('il-admin',{...appLocals(req),libs,suggestions}); });

app.get('/qr/:loanId',requireLogin,async (req,res)=>{ const loan=read('loans').find(l=>l.id===req.params.loanId); if(!loan) return res.status(404).send('QR bulunamadı'); const url=`Loan: ${loan.id}\nCode: ${loan.qr}`; const png=await QRCode.toDataURL(url); res.render('qr',{...appLocals(req),loan,png}); });

app.use((req,res)=>res.status(404).render('error',{...appLocals(req),title:'404',message:'Sayfa bulunamadı.'}));
app.listen(PORT,()=>console.log(`Library Legends running on port ${PORT}`));
