// ==================== CONFIGURATION ====================
const SUPABASE_URL = 'https://your-project-id.supabase.co';
const SUPABASE_ANON_KEY = 'your-anon-key';
const SMARTLINK1 = 'https://omg10.com/4/8629588';
const SMARTLINK2 = 'https://omg10.com/4/8627792';
const TELEGRAM_CHANNEL = 'https://t.me/+TCJNKW2sFFc2YWY0';
const YOUTUBE_CHANNEL = 'https://www.youtube.com/@hummingbirdtvke2255';

// ==================== INITIALIZATION ====================
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const tg = window.Telegram?.WebApp;
if (tg) tg.expand();

let currentUser = null;
let userData = null;
let allTasks = [];
let userCompletedTasks = [];
let isProcessing = false;

// ==================== ON LOAD ====================
document.addEventListener('DOMContentLoaded', async () => {
    console.log('App starting...');
    await initUser();
    await loadTasks();
    await loadDashboard();
    
    // Refresh timer every second for cooldowns
    setInterval(updateTaskTimers, 1000);
});

// ==================== USER INITIALIZATION ====================
async function initUser() {
    try {
        if (tg && tg.initDataUnsafe?.user) {
            currentUser = tg.initDataUnsafe.user;
        } else {
            // Testing fallback
            currentUser = {
                id: Date.now(),
                username: 'test_user_' + Math.random().toString(36).substring(2, 6),
                first_name: 'Test User'
            };
        }
        
        document.getElementById('userInfo').textContent = `Welcome, ${currentUser.first_name}!`;
        
        // Check if user exists in database
        const { data: existing } = await supabase
            .from('users')
            .select('*')
            .eq('telegram_id', currentUser.id)
            .single();
        
        if (!existing) {
            // Create new user
            const refCode = 'PAYFLEX' + Math.random().toString(36).substring(2, 8).toUpperCase();
            await supabase.from('users').insert({
                telegram_id: currentUser.id,
                username: currentUser.username || '',
                first_name: currentUser.first_name || 'User',
                referral_code: refCode,
                balance: 0.00
            });
            
            // Check for referral
            await checkAndProcessReferral();
        }
        
        // Load user data
        await refreshUserData();
        
    } catch (error) {
        console.error('Init error:', error);
        showToast('Error loading user data');
    }
}

async function refreshUserData() {
    const { data } = await supabase
        .from('users')
        .select('*')
        .eq('telegram_id', currentUser.id)
        .single();
    
    if (data) {
        userData = data;
        
        // Reset ads counter if new day
        if (userData.last_ad_watch) {
            const lastWatch = new Date(userData.last_ad_watch);
            const today = new Date();
            if (lastWatch.getDate() !== today.getDate() || 
                lastWatch.getMonth() !== today.getMonth() ||
                lastWatch.getFullYear() !== today.getFullYear()) {
                await supabase.from('users')
                    .update({ ads_watched_today: 0 })
                    .eq('id', userData.id);
                userData.ads_watched_today = 0;
            }
        }
    }
}

async function checkAndProcessReferral() {
    try {
        // Get referral code from URL if present
        const urlParams = new URLSearchParams(window.location.search);
        const refCode = urlParams.get('ref') || urlParams.get('start');
        
        if (!refCode) return;
        
        const { data: refUser } = await supabase
            .from('users')
            .select('*')
            .eq('referral_code', refCode)
            .single();
        
        if (refUser && refUser.telegram_id !== currentUser.id) {
            const { data: user } = await supabase
                .from('users')
                .select('id')
                .eq('telegram_id', currentUser.id)
                .single();
            
            // Check if already referred
            const { data: existingRef } = await supabase
                .from('referrals')
                .select('*')
                .eq('referred_id', user.id)
                .single();
            
            if (!existingRef) {
                await supabase.from('referrals').insert({
                    referrer_id: refUser.id,
                    referred_id: user.id,
                    reward: 0.50
                });
                
                await supabase.rpc('add_balance', {
                    user_id: refUser.id,
                    amount: 0.50
                });
                
                if (tg) {
                    tg.showPopup({
                        title: 'Welcome! 🎉',
                        message: 'You were referred! You both earned $0.50!',
                        buttons: [{type: 'ok'}]
                    });
                }
            }
        }
    } catch (error) {
        console.log('Referral check:', error);
    }
}

// ==================== LOAD TASKS ====================
async function loadTasks() {
    try {
        const { data: tasks } = await supabase
            .from('tasks')
            .select('*')
            .order('title');
        
        if (tasks && tasks.length > 0) {
            allTasks = tasks;
        }
        
        if (userData) {
            const { data: completed } = await supabase
                .from('user_tasks')
                .select('*')
                .eq('user_id', userData.id);
            
            userCompletedTasks = completed || [];
        }
        
        displayTasks();
    } catch (error) {
        console.error('Load tasks error:', error);
    }
}

// ==================== DISPLAY TASKS ====================
function displayTasks() {
    const container = document.getElementById('tasksList');
    
    if (!allTasks || allTasks.length === 0) {
        container.innerHTML = '<div style="text-align:center;padding:20px;color:#666;">No tasks available</div>';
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
                    ${completed && timeLeft > 0 ? `<div class="task-timer">Available in ${formatTime(timeLeft)}</div>` : ''}
                </div>
                ${buttonHtml}
            </div>
        `;
    }).join('');
}

function updateTaskTimers() {
    if (!allTasks || allTasks.length === 0) return;
    
    const container = document.getElementById('tasksList');
    const cards = container.querySelectorAll('.task-card');
    
    cards.forEach((card, index) => {
        if (index < allTasks.length) {
            const task = allTasks[index];
            const completed = userCompletedTasks.find(t => t.task_id === task.id);
            const timeLeft = getTimeLeft(completed);
            
            const btn = card.querySelector('.task-btn');
            const timer = card.querySelector('.task-timer');
            
            if (!completed || timeLeft <= 0) {
                if (btn && btn.classList.contains('cooldown')) {
                    btn.className = 'task-btn available';
                    btn.textContent = '▶ Do Task';
                    btn.onclick = () => doTask(task.id);
                }
                if (timer) timer.remove();
            } else {
                if (btn) {
                    btn.className = 'task-btn cooldown';
                    btn.textContent = '⏳ ' + formatTime(timeLeft);
                }
            }
        }
    });
}

function getTimeLeft(completedTask) {
    if (!completedTask) return 0;
    
    const completedAt = new Date(completedTask.completed_at);
    const nextAvailable = new Date(completedAt.getTime() + 24 * 60 * 60 * 1000);
    const now = new Date();
    return Math.max(0, nextAvailable - now);
}

function formatTime(ms) {
    if (ms <= 0) return 'Available';
    const hours = Math.floor(ms / (1000 * 60 * 60));
    const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((ms % (1000 * 60)) / 1000);
    return `${hours}h ${minutes}m ${seconds}s`;
}

// ==================== DO TASK ====================
async function doTask(taskId) {
    if (isProcessing) return;
    isProcessing = true;
    
    try {
        const task = allTasks.find(t => t.id === taskId);
        if (!task) return;
        
        // Anti-spam check
        const { data: recent } = await supabase
            .from('user_tasks')
            .select('*')
            .eq('user_id', userData.id)
            .eq('task_id', taskId)
            .order('completed_at', { ascending: false })
            .limit(1);
        
        if (recent && recent.length > 0) {
            const timeLeft = getTimeLeft(recent[0]);
            if (timeLeft > 0) {
                showToast('⏰ Task on cooldown. Please wait.');
                isProcessing = false;
                return;
            }
        }
        
        // Record completion
        await supabase.from('user_tasks').insert({
            user_id: userData.id,
            task_id: taskId
        });
        
        // Add reward
        await supabase.rpc('add_balance', {
            user_id: userData.id,
            amount: task.reward
        });
        
        // Determine which link to open
        let linkToOpen = task.link;
        
        // Open link
        if (tg) {
            tg.openLink(linkToOpen);
        } else {
            window.open(linkToOpen, '_blank');
        }
        
        showToast(`✅ Task completed! +$${parseFloat(task.reward).toFixed(2)}`);
        
        // Refresh data
        await refreshUserData();
        await loadTasks();
        await updateDashboard();
        
    } catch (error) {
        console.error('Task error:', error);
        showToast('❌ Error completing task');
    }
    
    isProcessing = false;
}

// ==================== WATCH AD ====================
async function watchAd() {
    if (isProcessing) return;
    isProcessing = true;
    
    try {
        // Check daily limit
        const adsToday = userData.ads_watched_today || 0;
        if (adsToday >= 10) {
            showToast('📺 Daily limit reached! 10/10 ads watched');
            isProcessing = false;
            return;
        }
        
        // Anti-spam: 30 second cooldown
        if (userData.last_ad_watch) {
            const secondsSince = (new Date() - new Date(userData.last_ad_watch)) / 1000;
            if (secondsSince < 30) {
                showToast(`⏳ Wait ${Math.ceil(30 - secondsSince)}s before next ad`);
                isProcessing = false;
                return;
            }
        }
        
        // Update user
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
        
        const remaining = 9 - adsToday;
        showToast(`📺 Ad watched! +$0.05 | ${remaining} ads left today`);
        
        await refreshUserData();
        await updateDashboard();
        
    } catch (error) {
        console.error('Ad error:', error);
        showToast('❌ Error watching ad');
    }
    
    isProcessing = false;
}

// ==================== DASHBOARD ====================
async function loadDashboard() {
    await refreshUserData();
    await updateDashboard();
}

async function updateDashboard() {
    if (!userData) return;
    
    // Balance
    document.getElementById('balance').textContent = 
        '$' + parseFloat(userData.balance || 0).toFixed(2);
    
    // Ads watched today
    document.getElementById('adsWatched').textContent = 
        (userData.ads_watched_today || 0) + '/10';
    
    // Referrals count
    const { count } = await supabase
        .from('referrals')
        .select('*', { count: 'exact' })
        .eq('referrer_id', userData.id);
    
    document.getElementById('referrals').textContent = count || 0;
    
    // Progress bar
    const tasksDone = userCompletedTasks.filter(ut => {
        const timeLeft = getTimeLeft(ut);
        return timeLeft > 0;
    }).length;
    
    const totalPossible = 15 + 10; // 15 tasks + 10 ads
    const progress = Math.min(100, ((tasksDone + (userData.ads_watched_today || 0)) / totalPossible) * 100);
    
    document.getElementById('progressFill').style.width = progress + '%';
    document.getElementById('progressText').textContent = 
        `${tasksDone + (userData.ads_watched_today || 0)}/${totalPossible} Completed`;
}

// ==================== WITHDRAWAL ====================
function showWithdrawal() {
    if (parseFloat(userData.balance || 0) < 5) {
        showToast('💰 Minimum withdrawal is $5.00');
        return;
    }
    document.getElementById('withdrawalOverlay').classList.add('active');
}

async function submitWithdrawal() {
    const amount = parseFloat(document.getElementById('withdrawAmount').value);
    const method = document.getElementById('paymentMethod').value;
    const details = document.getElementById('accountDetails').value;
    
    if (!amount || amount < 5) {
        showToast('❌ Minimum withdrawal is $5.00');
        return;
    }
    
    if (amount > parseFloat(userData.balance || 0)) {
        showToast('❌ Insufficient balance');
        return;
    }
    
    if (!method) {
        showToast('❌ Select payment method');
        return;
    }
    
    if (!details) {
        showToast('❌ Enter account details');
        return;
    }
    
    try {
        await supabase.from('withdrawals').insert({
            user_id: userData.id,
            amount: amount,
            method: method,
            account_details: details,
            status: 'pending'
        });
        
        await supabase.rpc('add_balance', {
            user_id: userData.id,
            amount: -amount
        });
        
        closeModal('withdrawalOverlay');
        showToast('✅ Withdrawal submitted! Processing in 24-48h');
        
        await refreshUserData();
        await updateDashboard();
        
        // Clear form
        document.getElementById('withdrawAmount').value = '';
        document.getElementById('paymentMethod').value = '';
        document.getElementById('accountDetails').value = '';
        
    } catch (error) {
        console.error('Withdrawal error:', error);
        showToast('❌ Error submitting withdrawal');
    }
}

// ==================== INVITE ====================
function showInvite() {
    const link = `https://t.me/PayFlex01Bot?start=${userData.referral_code}`;
    document.getElementById('referralLink').value = link;
    document.getElementById('inviteOverlay').classList.add('active');
    loadReferralList();
}

async function loadReferralList() {
    const { data } = await supabase
        .from('referrals')
        .select('*')
        .eq('referrer_id', userData.id)
        .order('created_at', { ascending: false });
    
    const container = document.getElementById('referralList');
    
    if (data && data.length > 0) {
        container.innerHTML = data.map(ref => `
            <div class="ref-item">
                <span class="ref-name">👤 User</span>
                <span class="ref-reward">+$${parseFloat(ref.reward).toFixed(2)}</span>
            </div>
        `).join('');
    } else {
        container.innerHTML = '<p style="color:#666;text-align:center;">No referrals yet. Share your link!</p>';
    }
}

function copyLink() {
    const input = document.getElementById('referralLink');
    input.select();
    document.execCommand('copy');
    showToast('📋 Link copied!');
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
    
    if (data && data.length > 0) {
        container.innerHTML = data.map(w => `
            <div class="history-item">
                <div class="history-amount">$${parseFloat(w.amount).toFixed(2)}</div>
                <div class="history-method">via ${w.method}</div>
                <div class="history-date">${new Date(w.created_at).toLocaleDateString()}</div>
                <span class="history-status status-${w.status}">${w.status}</span>
            </div>
        `).join('');
    } else {
        container.innerHTML = '<p style="color:#666;text-align:center;">No withdrawal history</p>';
    }
}

// ==================== MORE ====================
function showMore() {
    document.getElementById('moreOverlay').classList.add('active');
}

// ==================== NAVIGATION ====================
function showHome() {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.querySelector('.nav-btn').classList.add('active');
    document.querySelectorAll('.modal-overlay').forEach(m => m.classList.remove('active'));
}

// ==================== HELPERS ====================
function closeModal(id) {
    document.getElementById(id).classList.remove('active');
}

function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 2500);
}