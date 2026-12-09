'use strict';

const teamPageSize = 20;
const teamImageLimit = 2_000_000;
const team = {
  client: null,
  session: null,
  role: null,
  mode: 'login',
  recovery: false,
  records: [],
  members: [],
  page: 0,
  hasMore: false,
  loading: false,
  observer: null,
};

function teamConfigured() {
  const config = window.LASER_LAB_TEAM;
  return /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(config?.url ?? '') &&
    /^sb_publishable_[A-Za-z0-9_-]+$/.test(config?.publishableKey ?? '');
}

async function teamClient() {
  if (!teamConfigured()) throw Error('チーム共有の接続設定が必要です。');
  if (!team.client) {
    const {createClient} = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
    const {url, publishableKey} = window.LASER_LAB_TEAM;
    team.client = createClient(url, publishableKey, {auth:{storageKey:'laser-lab-team-auth'}});
    team.client.auth.onAuthStateChange((event, session) => {
      team.session = session;
      if (event === 'PASSWORD_RECOVERY') team.recovery = true;
      if (event === 'SIGNED_OUT') clearTeam();
      if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_OUT') && view === 'team') paint();
    });
  }
  return team.client;
}

function teamResult(result) {
  if (result.error) throw result.error;
  return result.data;
}

function clearTeam() {
  team.role = null;
  team.records = [];
  team.members = [];
  team.mode = 'login';
  team.recovery = false;
  team.hasMore = false;
  team.page = 0;
}

async function openTeam(page=0) {
  team.loading = teamConfigured();
  go('team');
  if (!team.loading) return;
  try {
    const client = await teamClient();
    team.session = teamResult(await client.auth.getSession()).session;
    if (!team.session || team.recovery) return;
    team.role = teamResult(await client.rpc('laser_team_role'));
    if (!team.role) {
      clearTeam();
      return;
    }
    const [records, members] = await Promise.all([
      client.from('laser_team_records').select('author_id, source_id, payload, has_after, updated_at')
        .order('updated_at', {ascending:false}).order('author_id').order('source_id')
        .range(page * teamPageSize, (page+1) * teamPageSize),
      team.role === 'admin'
        ? client.from('laser_team_members').select('email, active, role').order('email')
        : Promise.resolve({data:[]}),
    ]);
    team.records = teamResult(records).slice(0, teamPageSize);
    team.hasMore = records.data.length > teamPageSize;
    team.members = teamResult(members);
    team.page = page;
  } catch {
    clearTeam();
    notify('共有データを読み込めませんでした。時間をおいて再読み込みしてください。');
  } finally {
    team.loading = false;
    if (view==='team') paint();
  }
}

function teamField(label, name, type, autocomplete, attributes='') {
  return '<label class="field">'+label+'<input name="'+name+'" type="'+type+'" autocomplete="'+autocomplete+'" required '+attributes+'></label>';
}

function renderTeam() {
  const title = header('チーム共有','仕上がり写真と加工設定をメンバーで共有。');
  if (!teamConfigured()) return title+'<div class="panel"><p>チーム共有は接続設定後に利用できます。</p></div>';
  if (team.loading) return title+'<p role="status">読み込み中…</p>';
  if (team.recovery) {
    return title+'<form class="panel" data-team="recover"><h2>新しいパスワード</h2>'+
      teamField('新しいパスワード','password','password','new-password','minlength="8"')+
      '<button class="primary">更新する</button></form>';
  }
  if (!team.session) {
    const labels = {login:'ログイン',signup:'アカウント作成',reset:'再設定メールを送信'};
    return title+'<form class="panel" data-team="'+team.mode+'"><h2>'+labels[team.mode]+'</h2><div class="grid">'+
      teamField('メールアドレス','email','email','email','maxlength="254"')+
      (team.mode==='reset'?'':teamField('パスワード','password','password',team.mode==='signup'?'new-password':'current-password',team.mode==='signup'?'minlength="8"':''))+
      '</div><div class="actions"><button class="primary">'+labels[team.mode]+'</button>'+
      (team.mode==='login'?button('teamPasswordMode','初回登録','signup')+button('teamPasswordMode','パスワードを忘れた','reset'):button('teamPasswordMode','ログインに戻る','login'))+
      '</div></form>';
  }
  const actions = '<div class="actions">'+button('teamRefresh','再読み込み','0')+button('teamLogout','ログアウト')+'</div>';
  if (!team.role) return title+'<div class="panel"><p>このアカウントには共有へのアクセス権がありません。管理者に連絡してください。</p>'+actions+'</div>';
  const pages = '<div class="actions">'+(team.page>0?button('teamRefresh','前のページ',team.page-1):'')+
    (team.hasMore?button('teamRefresh','次のページ',team.page+1):'')+'</div>';
  return title+'<div class="panel"><div class="actions">'+button('teamNew','＋ 加工結果を記録','','primary')+actions+'</div></div>'+
    (team.records.length?'<div class="cards">'+team.records.map(sharedRecordCard).join('')+'</div>'+pages:
      '<div class="panel empty">このページには共有済みの加工記録がありません。</div>'+pages)+
    (team.role==='admin'?renderTeamMembers():'');
}

function sharedRecordCard(row, index) {
  const record = row.payload;
  const detail = Object.entries({...fields,...ratings}).filter(([key])=>key!=='memo')
    .map(([key,label])=>'<span class="muted">'+label+'</span><span>'+esc(show(key,record[key]))+'</span>').join('');
  return '<article class="card"><small>'+esc(String(record.date ?? '').replace('T',' '))+'</small><h2>'+esc(record.product || record.material || '実験')+'</h2>'+
    '<p class="muted">'+esc([record.material,record.color].filter(Boolean).join(' / '))+'</p>'+
    (row.has_after?'<p data-team-image="'+index+'" style="min-height:100px">仕上がり写真を読み込み中…</p>':'')+
    '<details><summary>加工設定と結果</summary><div class="detail-grid">'+detail+'</div>'+
    (record.memo?'<p class="memo">'+esc(record.memo)+'</p>':'')+'</details></article>';
}

function renderTeamMembers() {
  return '<section class="panel" style="margin-top:12px"><h2>メンバー管理</h2>'+
    '<form class="toolbar" data-team="add-member">'+teamField('追加するメールアドレス','email','email','email','maxlength="254"')+
    '<button class="primary">追加</button></form>'+
    team.members.map(member=>'<div class="toolbar"><span>'+esc(member.email)+'</span>'+
      (member.role==='admin'?'<small>管理者</small>':button('teamToggleMember',member.active?'アクセスを停止':'アクセスを再開',member.email))+'</div>').join('')+
    '</section>';
}

function stopTeamPhotoObserver() {
  team.observer?.disconnect();
  team.observer = null;
}

function watchTeamPhotos() {
  const items = document.querySelectorAll('[data-team-image]');
  if (!items.length) return;
  team.observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      team.observer?.unobserve(entry.target);
      void loadTeamPhoto(entry.target,team.records[Number(entry.target.dataset.teamImage)]);
    }
  },{rootMargin:'150px'});
  for (const item of items) team.observer.observe(item);
}

async function loadTeamPhoto(target, row) {
  if (!row) return;
  try {
    const result = await team.client.from('laser_team_records').select('after_photo')
      .eq('author_id',row.author_id).eq('source_id',row.source_id).single();
    if (target.isConnected) target.innerHTML = photo(teamResult(result).after_photo,'加工後');
  } catch {
    if (target.isConnected) target.textContent = '写真を表示できませんでした。';
  }
}

async function publishTeamRecord(record) {
  const client = await teamClient();
  const user = teamResult(await client.auth.getSession()).session?.user;
  if (!user) throw Error('共有するにはログインしてください。');
  const payload = cleanRecord(record);
  const afterPhoto = payload.after;
  if (afterPhoto.length > teamImageLimit) throw Error('仕上がり写真が大きすぎます。写真を撮り直すか縮小してください。');
  if (!payload.operator) payload.operator = user.email?.split('@')[0] || 'メンバー';
  for (const key of ['id','before','after','favorite','planId','row']) delete payload[key];
  teamResult(await client.from('laser_team_records').upsert({
    author_id:user.id, source_id:record.id, payload, after_photo:afterPhoto, updated_at:new Date().toISOString(),
  }));
}

async function shareExistingRecord(record) {
  if (!record) return;
  if (!team.role) {
    const returnTo = view;
    await openTeam();
    if (!team.role) {
      if (teamConfigured() && !team.session) notify('ログイン後、実験記録から共有する記録を選べます。');
      return;
    }
    go(returnTo);
  }
  if (!confirm('この加工設定と仕上がり写真をチームに共有しますか？')) return;
  await publishTeamRecord(record);
  await openTeam();
  notify('チームに共有しました。');
}

async function teamLogout() {
  const client = await teamClient();
  teamResult(await client.auth.signOut({scope:'local'}));
  team.session = null;
  clearTeam();
  paint();
}

function teamPasswordMode(mode) {
  team.mode = mode;
  paint();
}

async function teamToggleMember(email) {
  const member = team.members.find(item=>item.email===email);
  if (!member || member.role==='admin') return;
  if (member.active && !confirm('このメンバーのアクセスを停止しますか？ 過去の加工記録は残ります。')) return;
  teamResult(await team.client.from('laser_team_members').update({active:!member.active}).eq('email',email).select('email').single());
  await openTeam(team.page);
}

async function submitTeamForm(form) {
  const data = new FormData(form);
  const email = String(data.get('email') ?? '').trim().toLowerCase();
  const password = String(data.get('password') ?? '');
  const client = await teamClient();
  const redirectTo = new URL('./',location.href).href;
  try {
    switch (form.dataset.team) {
      case 'login':
        teamResult(await client.auth.signInWithPassword({email,password}));
        await openTeam();
        break;
      case 'signup':
        teamResult(await client.auth.signUp({email,password,options:{emailRedirectTo:redirectTo}}));
        teamPasswordMode('login');
        notify('確認メールが届いたら、リンクを開いてログインしてください。');
        break;
      case 'reset':
        teamResult(await client.auth.resetPasswordForEmail(email,{redirectTo}));
        teamPasswordMode('login');
        notify('登録済みのアドレスなら、再設定メールが届きます。');
        break;
      case 'recover':
        teamResult(await client.auth.updateUser({password}));
        team.recovery = false;
        await openTeam();
        notify('パスワードを更新しました。');
        break;
      case 'add-member':
        teamResult(await client.from('laser_team_members').insert({email}));
        await openTeam(team.page);
        notify('メンバーを追加しました。');
        break;
    }
  } catch (error) {
    if (error.code==='23505') throw Error('このメールアドレスは登録済みです。');
    if (form.dataset.team==='login') throw Error('ログインできませんでした。メールアドレスとパスワード、メール確認を確認してください。');
    throw Error('手続きを完了できませんでした。入力内容を確認して、再度お試しください。');
  }
}
