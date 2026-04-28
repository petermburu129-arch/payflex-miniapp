// Supabase Configuration - Replace with your actual Supabase details
const SUPABASE_URL = 'https://htxhqqncxgsowfistzxj.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh0eGhxcW5jeGdzb3dmaXN0enhqIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3NzM5Mjg5MCwiZXhwIjoyMDkyOTY4ODkwfQ.aPSbrmKQHA8a_rG8zaEP41YvzyYmk0tLZ0MiBux71zk';

// Initialize Supabase
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Initialize Telegram WebApp
const tg = window.Telegram.WebApp;
tg.expand();

// Global variables
let currentUser = null;
let userData = null;
let tasks = [];
let userTasks = [];

// Initialize the app
document.addEventListener('DOMContentLoaded', async () => {
    await initUser();
    await loadDashboard();
    await loadTasks();
    updateUI();
});

// Initialize user from Telegram
async function initUser() {
    const user = tg.initDataUnsafe?.user;
    
    if (!user) {
        // For testing in browser
        currentUser = {
            id: 123456789,
            username: 'test_user',
            first_name: 'Test User'
        };
    } else {
        currentUser = user;
    }
    
    document.getElementById('userInfo').textContent = 
        `Welcome, ${currentUser.first_name}!`;
    
    // Check if user exists in database
    const { data: existingUser } = await supabase
        .from('users')
        .select('*')
        .eq('telegram_id', currentUser.id)
        .single();
    
    if (!existingUser) {
        // Create new user
        const referralCode = generateReferralCode();
        await supabase
            .from('users')
            .insert({
                telegram_id: currentUser.id,
                username: currentUser.username,
                first_name: currentUser.first_name,
                referral_code: referralCode
            });
        
        // Check for referral
        checkReferral();
    }
    
    await loadUserData();
}

// Generate unique referral code
function generateReferralCode() {
    return 'PAYFLEX' + Math.random().toString(36).substring(2, 8).toUpperCase();
}

// Check if user was referred
async function checkReferral() {
    const urlParams = new URLSearchParams(window.location.search);
    const refCode = urlParams.get('ref');
    
    if (refCode && refCode !== userData?.referral_code) {
        // Find referrer
        const { data: referrer } = await supabase
            .from('users')
            .select('id, telegram_id')
            .eq('referral_code', refCode)
            .single();
        
        if (referrer && referrer.telegram_id !== currentUser.id) {
            // Check for self-referral prevention
            const { data: existingReferral } = await supabase
                .from('referrals')
                .select('*')
                .eq('referred_id', userData.id);
            
            if (!existingReferral || existingReferral.length === 0) {
                // Create referral
                await supabase
                    .from('referrals')
                    .insert({
                        referrer_id: referrer.id,
                        referred_id: userData.id,
                        reward: 0.50
                    });
                
                // Update referrer balance
                await supabase.rpc('add_balance', {
                    user_id: referrer.id,
                    amount: 0.50
                });
                
                // Show welcome message
                tg.showPopup({
                    title: 'Welcome! 🎉',
                    message: 'You were referred by a friend. You both earned $0.50!',
                    buttons: [{type: 'ok'}]
                });
            }
        }
    }
}

// Load user data
async function loadUserData() {
    const { data: user } = await supabase
        .from('users')
        .select('*')
        .eq('telegram_id', currentUser.id)
        .single();
    
    userData = user;
    
    // Reset ads watched today if it's a new day
    if (userData.last_ad_watch) {
        const lastWatch = new Date(userData.last_ad_watch);
        const today = new Date();
        if (lastWatch.getDate() !== today.getDate() || 
            lastWatch.getMonth() !== today.getMonth() ||
            lastWatch.getFullYear() !== today.getFullYear()) {
            await supabase
                .from('users')
                .update({ ads_watched_today: 0 })
                .eq('id', userData.id);
            userData.ads_watched_today = 0;
        }
    }
}

// Load dashboard data
async function loadDashboard() {
    await loadUserData();
    
    // Update balance display
    document.getElementById('balance').textContent = 
        `$${parseFloat(userData.balance).toFixed(2)}`;
    
    // Update ads watched
    document.getElementById('adsWatched').textContent = 
        userData.total_ads_watched || 0;
    
    // Update referrals count
    const { count: referralsCount } = await supabase
        .from('referrals')
        .select('*', { count: 'exact' })
        .eq('referrer_id', userData.id);
    
    document.getElementById('referrals').textContent = referralsCount || 0;
    
    // Update progress
    updateProgress();
}

// Update progress bar
async function updateProgress() {
    // Count completed tasks today
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const { count: todayTasks } = await supabase
        .from('user_tasks')
        .select('*', { count: 'exact' })
        .eq('user_id', userData.id)
        .gte('completed_at', today.toISOString());
    
    const totalDaily = 15 + (userData.ads_watched_today || 0);
    const maxDaily = 15 + 10; // 15 tasks + 10 ads
    
    const progress = (totalDaily / maxDaily) * 100;
    document.getElementById('progressFill').style.width = `${progress}%`;
    document.getElementById('progressText').textContent = 
        `${totalDaily}/${maxDaily} completed`;
}

// Load tasks
async function loadTasks() {
    const { data: allTasks } = await supabase
        .from('tasks')
        .select('*');
    
    tasks = allTasks;
    
    // Load user's completed tasks
    const { data: completedTasks } = await supabase
        .from('user_tasks')
        .select('*')
        .eq('user_id', userData.id);
    
    userTasks = completedTasks || [];
    
    displayTasks();
}

// Display tasks in the UI
function displayTasks() {
    const tasksList = document.getElementById('tasksList');
    tasksList.innerHTML = '';
    
    tasks.forEach(task => {
        const taskCompleted = userTasks.find(ut => ut.task_id === task.id);
        const canDoTask = checkTaskAvailability(task, taskCompleted);
        
        const taskElement = document.createElement('div');
        taskElement.className = 'task-item';
        
        let buttonHtml = '';
        let timerHtml = '';
        
        if (taskCompleted && !canDoTask.available) {
            // Show cooldown timer
            const nextAvailable = new Date(taskCompleted.completed_at);
            nextAvailable.setHours(nextAvailable.getHours() + task.cooldown_hours);
            const remaining = nextAvailable - new Date();
            
            if (remaining > 0) {
                const hours = Math.floor(remaining / (1000 * 60 * 60));
                const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
                const seconds = Math.floor((remaining % (1000 * 60)) / 1000);
                
                buttonHtml = `<button class="task-btn cooldown" disabled>
                    Available in ${hours}h ${minutes}m ${seconds}s
                </button>`;
                
                // Update timer every second
                setTimeout(() => displayTasks(), 1000);
            } else {
                buttonHtml = `<button class="task-btn available" onclick="completeTask('${task.id}')">
                    Do Task
                </button>`;
            }
        } else if (canDoTask.available) {
            buttonHtml = `<button class="task-btn available" onclick="completeTask('${task.id}')">
                Do Task
            </button>`;
        } else {
            buttonHtml = `<button class="task-btn completed" disabled>
                Completed
            </button>`;
        }
        
        taskElement.innerHTML = `
            <div class="task-info">
                <div class="task-title">${task.title}</div>
                <div class="task-reward">+$${parseFloat(task.reward).toFixed(2)}</div>
                ${timerHtml}
            </div>
            ${buttonHtml}
        `;
        
        tasksList.appendChild(taskElement);
    });
}

// Check if task is available
function checkTaskAvailability(task, taskCompleted) {
    if (!taskCompleted) {
        return { available: true };
    }
    
    const completedAt = new Date(taskCompleted.completed_at);
    const now = new Date();
    const hoursSinceCompletion = (now - completedAt) / (1000 * 60 * 60);
    
    return {
        available: hoursSinceCompletion >= task.cooldown_hours,
        nextAvailable: new Date(completedAt.getTime() + task.cooldown_hours * 60 * 60 * 1000)
    };
}

// Complete a task
async function completeTask(taskId) {
    // Prevent quick clicking
    const button = event.target;
    button.disabled = true;
    
    try {
        const task = tasks.find(t => t.id === taskId);
        
        // Anti-spam check
        const { data: recentCompletion } = await supabase
            .from('user_tasks')
            .select('*')
            .eq('user_id', userData.id)
            .eq('task_id', taskId)
            .order('completed_at', { ascending: false })
            .limit(1);
        
        if (recentCompletion && recentCompletion.length > 0) {
            const lastCompletion = new Date(recentCompletion[0].completed_at);
            const now = new Date();
            const hoursSinceLastCompletion = (now - lastCompletion) / (1000 * 60 * 60);
            
            if (hoursSinceLastCompletion < task.cooldown_hours) {
                tg.showPopup({
                    title: 'Task Cooldown',
                    message: `You need to wait before completing this task again.`,
                    buttons: [{type: 'ok'}]
                });
                button.disabled = false;
                return;
            }
        }
        
        // Record task completion
        await supabase
            .from('user_tasks')
            .insert({
                user_id: userData.id,
                task_id: taskId
            });
        
        // Update user balance
        await supabase.rpc('add_balance', {
            user_id: userData.id,
            amount: task.reward
        });
        
        // Open the task link
        tg.openLink(task.link);
        
        // Show success message
        tg.showPopup({
            title: 'Task Completed! 🎉',
            message: `You earned $${task.reward.toFixed(2)} for completing this task.`,
            buttons: [{type: 'ok'}]
        });
        
        // Reload data
        await loadDashboard();
        await loadTasks();
        updateUI();
        
    } catch (error) {
        console.error('Error completing task:', error);
        tg.showPopup({
            title: 'Error',
            message: 'Failed to complete task. Please try again.',
            buttons: [{type: 'ok'}]
        });
    }
    
    button.disabled = false;
}

// Watch ad function
async function watchAd() {
    // Prevent quick clicking
    const button = event?.target;
    if (button) button.disabled = true;
    
    try {
        // Check daily limit
        if ((userData.ads_watched_today || 0) >= 10) {
            tg.showPopup({
                title: 'Daily Limit Reached',
                message: 'You have reached the maximum 10 ads per day. Come back tomorrow!',
                buttons: [{type: 'ok'}]
            });
            if (button) button.disabled = false;
            return;
        }
        
        // Anti-spam: Check last ad watch time
        if (userData.last_ad_watch) {
            const lastWatch = new Date(userData.last_ad_watch);
            const now = new Date();
            const secondsSinceLastWatch = (now - lastWatch) / 1000;
            
            if (secondsSinceLastWatch < 30) {
                tg.showPopup({
                    title: 'Please Wait',
                    message: 'You can only watch one ad every 30 seconds.',
                    buttons: [{type: 'ok'}]
                });
                if (button) button.disabled = false;
                return;
            }
        }
        
        // Update ads watched
        await supabase
            .from('users')
            .update({
                total_ads_watched: (userData.total_ads_watched || 0) + 1,
                ads_watched_today: (userData.ads_watched_today || 0) + 1,
                last_ad_watch: new Date().toISOString()
            })
            .eq('id', userData.id);
        
        // Update balance
        await supabase.rpc('add_balance', {
            user_id: userData.id,
            amount: 0.05
        });
        
        // Open smartlink 2
        tg.openLink('https://omg10.com/4/8627792');
        
        // Reload data
        await loadDashboard();
        
        tg.showPopup({
            title: 'Ad Watched! 📺',
            message: 'You earned $0.05. Ads remaining today: ' + (9 - (userData.ads_watched_today || 0)),
            buttons: [{type: 'ok'}]
        });
        
    } catch (error) {
        console.error('Error watching ad:', error);
        tg.showPopup({
            title: 'Error',
            message: 'Failed to watch ad. Please try again.',
            buttons: [{type: 'ok'}]
        });
    }
    
    if (button) button.disabled = false;
}

// Show withdrawal modal
function showWithdrawal() {
    if (parseFloat(userData.balance) < 5) {
        tg.showPopup({
            title: 'Insufficient Balance',
            message: 'Minimum withdrawal amount is $5.00. Keep earning!',
            buttons: [{type: 'ok'}]
        });
        return;
    }
    
    document.getElementById('withdrawalModal').classList.add('active');
    
    // Handle payment method change
    document.getElementById('paymentMethod').addEventListener('change', function() {
        const detailsGroup = document.getElementById('accountDetailsGroup');
        const label = document.getElementById('accountDetailsLabel');
        
        if (this.value) {
            detailsGroup.style.display = 'block';
            switch(this.value) {
                case 'paypal':
                    label.textContent = 'PayPal Email';
                    break;
                case 'mpesa':
                    label.textContent = 'M-Pesa Phone Number';
                    break;
                case 'binance':
                    label.textContent = 'Binance Pay ID';
                    break;
                default:
                    label.textContent = 'Account Details';
            }
        } else {
            detailsGroup.style.display = 'none';
        }
    });
}

// Submit withdrawal request
async function submitWithdrawal() {
    const amount = document.getElementById('withdrawAmount').value;
    const method = document.getElementById('paymentMethod').value;
    const details = document.getElementById('accountDetails').value;
    
    // Validation
    if (!amount || parseFloat(amount) < 5) {
        alert('Minimum withdrawal is $5.00');
        return;
    }
    
    if (parseFloat(amount) > parseFloat(userData.balance)) {
        alert('Insufficient balance');
        return;
    }
    
    if (!method) {
        alert('Please select a payment method');
        return;
    }
    
    if (!details) {
        alert('Please enter your account details');
        return;
    }
    
    try {
        // Create withdrawal request
        await supabase
            .from('withdrawals')
            .insert({
                user_id: userData.id,
                amount: parseFloat(amount),
                method: method,
                account_details: details,
                status: 'pending'
            });
        
        // Deduct from balance
        await supabase.rpc('add_balance', {
            user_id: userData.id,
            amount: -parseFloat(amount)
        });
        
        closeModal();
        
        tg.showPopup({
            title: 'Withdrawal Requested! 💳',
            message: `Your withdrawal of $${amount} via ${method} will be processed within 24-48 hours.`,
            buttons: [{type: 'ok'}]
        });
        
        await loadDashboard();
        
    } catch (error) {
        console.error('Error submitting withdrawal:', error);
        alert('Failed to submit withdrawal. Please try again.');
    }
}

// Show invite page
function showInvite() {
    const referralLink = `https://t.me/PayFlex01Bot?start=${userData.referral_code}`;
    document.getElementById('referralLink').value = referralLink;
    document.getElementById('inviteModal').classList.add('active');
    
    loadReferralList();
}

// Load referral list
async function loadReferralList() {
    const { data: referrals } = await supabase
        .from('referrals')
        .select(`
            *,
            referred:users!referred_id(first_name, username)
        `)
        .eq('referrer_id', userData.id);
    
    const referralList = document.getElementById('referralList');
    if (referrals && referrals.length > 0) {
        referralList.innerHTML = referrals.map(ref => `
            <div style="padding: 10px; border-bottom: 1px solid #eee;">
                <strong>${ref.referred?.first_name || 'User'}</strong>
                <span style="float: right; color: #28a745;">+$${ref.reward}</span>
            </div>
        `).join('');
    } else {
        referralList.innerHTML = '<p>No referrals yet. Start sharing your link!</p>';
    }
}

// Copy referral link
function copyReferralLink() {
    const linkInput = document.getElementById('referralLink');
    linkInput.select();
    document.execCommand('copy');
    
    tg.showPopup({
        title: 'Link Copied! 📋',
        message: 'Share this link with your friends to earn $0.50 per referral!',
        buttons: [{type: 'ok'}]
    });
}

// Show history
async function showHistory() {
    document.getElementById('historyModal').classList.add('active');
    
    const { data: history } = await supabase
        .from('withdrawals')
        .select('*')
        .eq('user_id', userData.id)
        .order('created_at', { ascending: false })
        .limit(20);
    
    const historyList = document.getElementById('historyList');
    if (history && history.length > 0) {
        historyList.innerHTML = history.map(item => `
            <div style="padding: 10px; border-bottom: 1px solid #eee; margin-bottom: 10px;">
                <div><strong>$${item.amount}</strong> via ${item.method}</div>
                <div style="color: #666; font-size: 12px;">
                    ${new Date(item.created_at).toLocaleDateString()}
                </div>
                <div style="color: ${
                    item.status === 'pending' ? '#ffc107' : 
                    item.status === 'completed' ? '#28a745' : '#dc3545'
                };">
                    Status: ${item.status}
                </div>
            </div>
        `).join('');
    } else {
        historyList.innerHTML = '<p>No withdrawal history yet.</p>';
    }
}

// Navigation
function showPage(page) {
    // Update nav buttons
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    switch(page) {
        case 'home':
            document.querySelectorAll('.nav-btn')[0].classList.add('active');
            closeModal();
            break;
        case 'invite':
            document.querySelectorAll('.nav-btn')[1].classList.add('active');
            showInvite();
            break;
        case 'history':
            document.querySelectorAll('.nav-btn')[2].classList.add('active');
            showHistory();
            break;
        case 'more':
            document.querySelectorAll('.nav-btn')[3].classList.add('active');
            document.getElementById('moreModal').classList.add('active');
            break;
    }
}

// Close modal
function closeModal() {
    document.querySelectorAll('.modal').forEach(modal => {
        modal.classList.remove('active');
    });
}

// Update UI
function updateUI() {
    // This function can be used to update any dynamic UI elements
    console.log('UI updated');
}

// Add database function for balance updates
// Run this in Supabase SQL Editor:
/*
CREATE OR REPLACE FUNCTION add_balance(user_id UUID, amount DECIMAL)
RETURNS void AS $$
BEGIN
    UPDATE users 
    SET balance = balance + amount
    WHERE id = user_id;
END;
$$ LANGUAGE plpgsql;
*/