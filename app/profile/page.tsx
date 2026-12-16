import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { Mail, Shield, ShieldCheck, Calendar, Activity } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function ProfilePage() {
    const session = await getServerSession(authOptions);

    if (!session || !session.user) {
        redirect("/login");
    }

    const { user } = session;
    const userWithRole = user;

    return (
        <div className="min-h-screen bg-background py-12 text-foreground">
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
                {/* Header */}
                <div className="mb-8">
                    <h1 className="text-3xl font-bold text-foreground tracking-tight">Your Profile</h1>
                    <p className="text-muted-foreground mt-1">Manage your account information and preferences.</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                    {/* Main Info Card */}
                    <Card className="md:col-span-2 border border-border shadow-sm rounded-3xl overflow-hidden bg-card">
                        <CardHeader className="bg-card border-b border-border p-8">
                            <div className="flex items-center gap-6">
                                <div className="w-20 h-20 rounded-full bg-[var(--q2c-action)] flex items-center justify-center text-[var(--q2c-action-text)] text-3xl font-bold shadow-md">
                                    {(user.name || user.email || '?')[0].toUpperCase()}
                                </div>
                                <div>
                                    <CardTitle className="text-2xl font-bold text-foreground">{user.name}</CardTitle>
                                    <p className="text-muted-foreground font-medium">{user.email}</p>
                                </div>
                            </div>
                        </CardHeader>
                        <CardContent className="p-8">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2 text-muted-foreground mb-1">
                                        <Mail size={16} />
                                        <span className="text-xs font-bold uppercase tracking-wider">Email Address</span>
                                    </div>
                                    <p className="text-foreground font-semibold">{user.email}</p>
                                </div>
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2 text-muted-foreground mb-1">
                                        <Shield size={16} />
                                        <span className="text-xs font-bold uppercase tracking-wider">Access Role</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border border-[var(--status-info-border)]">
                                            {userWithRole.role}
                                        </span>
                                    </div>
                                </div>
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2 text-muted-foreground mb-1">
                                        <Activity size={16} />
                                        <span className="text-xs font-bold uppercase tracking-wider">Account Status</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border border-[var(--status-success-border)]">
                                            Active
                                        </span>
                                    </div>
                                </div>
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2 text-muted-foreground mb-1">
                                        <Calendar size={16} />
                                        <span className="text-xs font-bold uppercase tracking-wider">Member Since</span>
                                    </div>
                                    <p className="text-foreground font-semibold italic">N/A</p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Sidebar Security Info */}
                    <div className="space-y-6">
                        <Card className="border border-border shadow-sm rounded-3xl p-6 bg-slate-900 dark:bg-card text-white dark:text-foreground">
                            <div className="w-12 h-12 rounded-2xl bg-white/10 dark:bg-primary/15 flex items-center justify-center mb-6">
                                <ShieldCheck className="w-6 h-6 text-[#2B95FF]" />
                            </div>
                            <h3 className="text-lg font-bold mb-2">Security Verification</h3>
                            <p className="text-slate-300 dark:text-muted-foreground text-sm leading-relaxed mb-6">
                                Your account is protected by industry-standard encryption and role-based access control.
                            </p>
                            <div className="pt-4 border-t border-white/10 dark:border-border">
                                <p className="text-[10px] font-bold text-slate-400 dark:text-muted-foreground uppercase tracking-widest">Last Login</p>
                                <p className="text-xs font-medium text-slate-200 dark:text-foreground">Just now</p>
                            </div>
                        </Card>

                        <div className="p-6 bg-[var(--status-warning-bg)] rounded-3xl border border-[var(--status-warning-border)]">
                            <h4 className="text-sm font-bold text-[var(--status-warning-fg)] mb-2">Notice</h4>
                            <p className="text-xs text-[var(--status-warning-fg)]/90 leading-relaxed">
                                To change your email or password, please contact the system administrator.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
