// ==================== YOUR SUPABASE DETAILS - REPLACE THESE! ====================
const SUPABASE_URL = 'https://htxhqqncxgsowfistzxj.supabase.co/rest/v1/'; // ← CHANGE THIS
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0eGhxcW5jeGdzb3dmaXN0enhqIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3NzM5Mjg5MCwiZXhwIjoyMDkyOTY4ODkwfQ.aPSbrmKQHA8a_rG8zaEP41YvzyYmk0tLZ0MiBux71zk'; // ← CHANGE THIS
// ================================================================================

const SMARTLINK1 = 'https://omg10.com/4/8629588';
const SMARTLINK2 = 'https://omg10.com/4/8627792';

// Initialize Supabase
let supabase;
try {
    supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    console.log('✅ Supabase initialized');
} catch(e) {
    console.error('❌ Supabase init failed:', e);
}

const tg = window.Telegram?.WebApp;
if (tg) tg.expand();

let currentUser = null;
let userData = null;
let allTasks = [];
let userCompletedTasks = [];
let isProcessing = false;

document.addEventListener('DOMContentLoaded', async () => {
    console.log('🚀 App starting...');
    console.log('Supabase URL:', SUPABASE_URL);
    
    await initUser();
    await loadTasksFromDB();
    await updateDashboardUI();
    
    setInterval(updateTaskTimers, 1000);
});

// ==================== INIT USER ====================
async function initUser() {
    try {
        if (tg && tg.initDataUnsafe?.user) {
            currentUser = tg.initDataUnsafe.user;
            console.log('📱 Telegram user:', currentUser);
        } else {
            currentUser = {
                id: Math.floor(Math.random() * 999999),
                username: 'test_user',
                first_name: 'Test'
            };
            console.log('🧪 Test user:', currentUser);
        }
        
        document.getElementById('userInfo').textContent = `Welcome, ${currentUser.first_name}!`;
        
        // Check if user exists
        console.log('🔍 Checking if user exists...');
        const { data: existing, error: userError } = await supabase
            .from('users')
            .select('*')
            .eq('telegram_id', currentUser.id)
            .single();
        
        if (userError) {
            console.log('User query error (may be normal if new):', userError.message);
        }
        
        if (!existing) {
            console.log('👤 Creating new user...');
            const refCode = 'PAYFLEX' + Math.random().toString(36).substring(2, 8).toUpperCase();
            
            const { error: insertError } = await supabase
                .from('users')
                .insert({
                    telegram_id: currentUser.id,
                    username: currentUser.username || '',
                    first_name: currentUser.first_name || 'User',
                    referral_code: refCode,
                    balance: 0.00,
                    total_ads_watched: 0,
                    ads_watched_today: 0
                });
            
            if (insertError) {
                console.error('❌ Failed to create user:', insertError);
            } else {
                console.log('✅ User created');
            }
        } else {
            console.log('✅ User exists:', existing.first_name);
        }
        
        // Load fresh user data
        const { data: freshUser } = await supabase
            .from('users')
            .select('*')
            .eq('telegram_id', currentUser.id)
            .single();
        
        if (freshUser) {
            userData = freshUser;
            console.log('💰 Balance:', userData.balance);
        }
        
    } catch (error) {
        console.error('❌ Init user error:', error);
        document.getElementById('userInfo').textContent = 'Error loading user';
    }
}

// ==================== LOAD TASKS ====================
async function loadTasksFromDB() {
    console.log('📋 Loading tasks...');
    
    try {
        const { data: tasks, error } = await supabase
            .from('tasks')
            .select('*');
        
        if (error) {
            console.error('❌ Tasks query error:', error);
            document.getElementById('tasksList').innerHTML = 
                `<div style="color:red;padding:20px;text-align:center;">
                    Error loading tasks: ${error.message}
                    <br><br>
                    <small>Make sure tasks table exists in Supabase</small>
                </div>`;
            return;
        }
        
        if (!tasks || tasks.length === 0) {
            console.warn('⚠️ No tasks found!');
            document.getElementById('tasksList').innerHTML = 
                `<div style="color:orange;padding:20px;text-align:center;">
                    No tasks found in database!
                    <br><br>
                    <small>Run the SQL INSERT query in Supabase to add tasks</small>
                </div>`;
            return;
        }
        
        console.log(`✅ Loaded ${tasks.length} tasks`);
        allTasks = tasks;
        
        // Load completed tasks
        if (userData) {
            const { data: completed } = await supabase
                .from('user_tasks')
                .select('*')
                .eq('user_id', userData.id);
            
            userCompletedTasks = completed || [];
            console.log(`✅ Loaded ${userCompletedTasks.length} completed tasks`);
        }
        
        displayTasks();
        
    } catch (error) {
        console.error('❌ Load tasks error:', error);
        document.getElementById('tasksList').innerHTML = 
            `<div style="color:red;padding:20px;text-align:center;">
                Error: ${error.message}
            </div>`;
    }
}

// ==================== DISPLAY TASKS ====================
function displayTasks() {
    const container = document.getElementById('tasksList');
    
    if (!allTasks || allTasks.length === 0) {
        container.innerHTML = '<div style="text-align:center;padding:20px;">No tasks to display</div>';
        return;
    }
    
    container.innerHTML = allTasks.map(task => {
        const completed = userCompletedTasks.find(t => t.task_id === task.id);
        const timeLeft = getTimeLeft(completed);
        
        let buttonHtml = '';
        if (!completed || timeLeft <= 0) {
            buttonHtml = `<button class="task-btn available" onclick="doTask('${task.id}')">▶ Do Task</button>`;
        } else {
            buttonHtml = `<button class="task-btn cooldown">⏳ ${formatTime(timeLeft)}</button>`;
        }
        
        return `
            <div class="task-card">
                <div class="task-info">
                    <div class="task-title">${task.title}</div>
                    <div class="task-reward">+$${parseFloat(task.reward).toFixed(2)}</div>
                    ${completed && timeLeft > 0 ? `<div class="task-timer">Resets in ${formatTime(timeLeft)}</div>` : ''}
                </div>
                ${buttonHtml}
            </div>
        `;
    }).join('');
    
    console.log('🎨 Tasks displayed:', allTasks.length);
}

// ==================== UPDATE TIMERS ====================
function updateTaskTimers() {
    if (!allTasks.length) return;
    
    const cards = document.querySelectorAll('.task-card');
    cards.forEach((card, index) => {
        if (index >= allTasks.length) return;
        
        const task = allTasks[index];
        const completed = userCompletedTasks.find(t => t.task_id === task.id);
        const timeLeft = getTimeLeft(completed);
        const btn = card.querySelector('.task-btn');
        
        if (!btn) return;
        
        if (!completed || timeLeft <= 0) {
            if (btn.classList.contains('cooldown')) {
                btn.className = 'task-btn available';
                btn.textContent = '▶ Do Task';
                btn.onclick = () => doTask(task.id);
            }
        } else {
            btn.className = 'task-btn cooldown';
            btn.textContent = '⏳ ' + formatTime(timeLeft);
        }
    });
}

// ==================== DO TASK ====================
async function doTask(taskId) {
    if (isProcessing) return;
    isProcessing = true;
    
    try {
        const task = allTasks.find(t => t.id === taskId);
        if (!task) {
            showToast('Task not found');
            isProcessing = false;
            return;
        }
        
        console.log('📝 Doing task:', task.title);
        
        // Record completion
        const { error: insertError } = await supabase
            .from('user_tasks')
            .insert({
                user_id: userData.id,
                task_id: taskId
            });
        
        if (insertError) {
            console.error('Insert error:', insertError);
            showToast('Error completing task');
            isProcessing = false;
            return;
        }
        
        // Add balance
        const { error: balanceError } = await supabase.rpc('add_balance', {
            user_id: userData.id,
            amount: task.reward
        });
        
        if (balanceError) console.error('Balance error:', balanceError);
        
        // Open link
        if (tg) {
            tg.openLink(task.link);
        } else {
            window.open(task.link, '_blank');
        }
        
        showToast(`✅ +$${parseFloat(task.reward).toFixed(2)}`);
        
        // Refresh
        await refreshAll();
        
    } catch (error) {
        console.error('Task error:', error);
        showToast('Error');
    }
    
    isProcessing = false;
}

// ==================== WATCH AD ====================
async function watchAd() {
    if (isProcessing) return;
    isProcessing = true;
    
    try {
        const adsToday = userData.ads_watched_today || 0;
        
        if (adsToday >= 10) {
            showToast('📺 Daily limit reached (10/10)');
            isProcessing = false;
            return;
        }
        
        // Update ads count
        await supabase.from('users')
            .update({
                total_ads_watched: (userData.total_ads_watched || 0) + 1,
                ads_watched_today: adsToday + 1,
                last_ad_watch: new Date().toISOString()
            })
            .eq('id', userData.id);
        
        // Add reward
        await supabase.rpc('add_balance', {
            user_id: userData.id,
            amount: 0.05
        });
        
        // Open smartlink 2
        if (tg) {
            tg.openLink(SMARTLINK2);
        } else {
            window.open(SMARTLINK2, '_blank');
        }
        
        showToast(`📺 +$0.05 | ${9 - adsToday} ads left`);
        
        await refreshAll();
        
    } catch (error) {
        console.error('Ad error:', error);
        showToast('Error watching ad');
    }
    
    isProcessing = false;
}

// ==================== UPDATE DASHBOARD ====================
async function updateDashboardUI() {
    if (!userData) return;
    
    document.getElementById('balance').textContent = '$' + parseFloat(userData.balance || 0).toFixed(2);
    document.getElementById('adsWatched').textContent = (userData.ads_watched_today || 0) + '/10';
    
    // Count referrals
    const { count } = await supabase
        .from('referrals')
        .select('*', { count: 'exact' })
        .eq('referrer_id', userData.id);
    
    document.getElementById('referrals').textContent = count || 0;
    
    // Progress
    const tasksDone = userCompletedTasks.filter(ut => getTimeLeft(ut) > 0).length;
    const total = 15 + 10;
    const progress = Math.min(100, ((tasksDone + (userData.ads_watched_today || 0)) / total) * 100);
    
    document.getElementById('progressFill').style.width = progress + '%';
    document.getElementById('progressText').textContent = 
        `${tasksDone + (userData.ads_watched_today || 0)}/${total} Completed`;
}

// ==================== WITHDRAWAL ====================
function showWithdrawal() {
    if (parseFloat(userData.balance || 0) < 5) {
        showToast('💰 Minimum withdrawal: $5.00');
        return;
    }
    document.getElementById('withdrawalOverlay').classList.add('active');
}

async function submitWithdrawal() {
    const amount = parseFloat(document.getElementById('withdrawAmount').value);
    const method = document.getElementById('paymentMethod').value;
    const details = document.getElementById('accountDetails').value;
    
    if (!amount || amount < 5) { showToast('Min $5.00'); return; }
    if (amount > parseFloat(userData.balance || 0)) { showToast('Insufficient balance'); return; }
    if (!method) { showToast('Select method'); return; }
    if (!details) { showToast('Enter details'); return; }
    
    try {
        await supabase.from('withdrawals').insert({
            user_id: userData.id,
            amount: amount,
            method: method,
            account_details: details,
            status: 'pending'
        });
        
        await supabase.rpc('add_balance', { user_id: userData.id, amount: -amount });
        
        closeModal('withdrawalOverlay');
        showToast('✅ Withdrawal submitted!');
        await refreshAll();
        
    } catch (error) {
        console.error(error);
        showToast('Error');
    }
}

// ==================== INVITE ====================
function showInvite() {
    if (userData?.referral_code) {
        document.getElementById('referralLink').value = 
            `https://t.me/PayFlex01Bot?start=${userData.referral_code}`;
    }
    document.getElementById('inviteOverlay').classList.add('active');
    
    supabase.from('referrals')
        .select('*')
        .eq('referrer_id', userData.id)
        .then(({ data }) => {
            const container = document.getElementById('referralList');
            if (data?.length) {
                container.innerHTML = data.map(r => 
                    `<div class="ref-item">
                        <span>👤 User</span>
                        <span class="ref-reward">+$${r.reward}</span>
                    </div>`
                ).join('');
            }
        });
}

function copyLink() {
    document.getElementById('referralLink').select();
    document.execCommand('copy');
    showToast('📋 Copied!');
}

// ==================== HISTORY ====================
async function showWithdrawals() {
    document.getElementById('historyOverlay').classList.add('active');
    
    const { data } = await supabase
        .from('withdrawals')
        .select('*')
        .eq('user_id', userData.id)
        .order('created_at', { ascending: false });
    
    const container = document.getElementById('historyList');
    if (data?.length) {
        container.innerHTML = data.map(w => `
            <div class="history-item">
                <div class="history-amount">$${w.amount}</div>
                <div class="history-method">${w.method}</div>
                <span class="history-status status-${w.status}">${w.status}</span>
            </div>
        `).join('');
    }
}

// ==================== HELPERS ====================
function showMore() {
    document.getElementById('moreOverlay').classList.add('active');
}

function showHome() {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.nav-btn')[0].classList.add('active');
    document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active'));
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
}

function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
}

function getTimeLeft(completedTask) {
    if (!completedTask) return 0;
    const next = new Date(completedTask.completed_at).getTime() + 24*60*60*1000;
    return Math.max(0, next - Date.now());
}

function formatTime(ms) {
    if (ms <= 0) return 'Available';
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    return `${h}h ${m}m ${s}s`;
}

async function refreshAll() {
    const { data } = await supabase.from('users').select('*').eq('telegram_id', currentUser.id).single();
    if (data) userData = data;
    
    const { data: completed } = await supabase.from('user_tasks').select('*').eq('user_id', userData.id);
    userCompletedTasks = completed || [];
    
    displayTasks();
    await updateDashboardUI();
}