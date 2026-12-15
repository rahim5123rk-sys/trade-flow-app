import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import {router, useFocusEffect} from 'expo-router'; // Added useFocusEffect
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {FadeInDown} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Onboarding, {OnboardingTip} from '../../../../components/Onboarding';
import {SwipeableJobCard} from '../../../../components/SwipeableJobCard';
import {Colors, UI} from '../../../../constants/theme';
import SegmentedControl from '../../../../components/ui/SegmentedControl';
import {SkeletonList} from '../../../../components/ui/Skeleton';
import {useJobs} from '../../../../hooks/useJobs';
import {useRealtimeJobs} from '../../../../hooks/useRealtime';
import {useWorkers} from '../../../../hooks/useWorkers';
import {supabase} from '../../../../src/config/supabase';
import {useAuth} from '../../../../src/context/AuthContext';
import {useAppTheme} from '../../../../src/context/ThemeContext';

const JOBS_TIPS: OnboardingTip[] = [
  {
    title: 'Your full jobs list',
    description: 'Every job lives here, newest first. Tap one to open it, or swipe across to update its status quickly.',
    icon: 'briefcase-outline',
    position: 'center',
    arrowDirection: 'none',
    accent: '#1D4ED8',
  },
  {
    title: 'Search by name or ref',
    description: 'Type a customer name, address or job number (like JR-0007) to find the right job in seconds.',
    icon: 'search-outline',
    position: 'top',
    arrowDirection: 'up',
    accent: '#0284C7',
    hint: 'The search bar sits right at the top of this screen.',
  },
  {
    title: 'Switch between tabs',
    description: 'Active shows what you\'re working on. Completed shows the rest. Use the filter chips to narrow down by status - like hiding paid jobs.',
    icon: 'funnel-outline',
    position: 'top',
    arrowDirection: 'up',
    accent: '#7C3AED',
  },
  {
    title: 'Swipe to change status',
    description: 'Slide a job to the right to move it forward - Start, then Done, then Paid. No need to open it.',
    icon: 'swap-horizontal-outline',
    position: 'center',
    arrowDirection: 'none',
    accent: '#10B981',
    demo: 'swipe-right',
    hint: 'Swipe the other way (left) to reopen a finished job or remove it.',
  },
  {
    title: 'Add a new job',
    description: 'The big + button at the bottom right adds a new job. Pick a customer, set the date, and you\'re done.',
    icon: 'add-circle-outline',
    position: 'bottom',
    arrowDirection: 'down',
    accent: '#D97706',
  },
];

const GLASS_BG = UI.glass.bg;
const GLASS_BORDER = UI.glass.border;
const DONE_STATUSES = new Set(['complete', 'paid']);

type ScopeFilter = 'all' | 'mine';
type JobTab = 'active' | 'completed' | 'workers';
type ActiveStatusFilter = 'all' | 'pending' | 'in_progress';
type CompletedStatusFilter = 'all' | 'complete' | 'paid';
type SortKey = 'scheduled' | 'created' | 'status' | 'customer';

const SORT_OPTIONS: {key: SortKey; label: string}[] = [
  {key: 'scheduled', label: 'Scheduled date'},
  {key: 'created', label: 'Date created'},
  {key: 'status', label: 'Status'},
  {key: 'customer', label: 'Customer'},
];
const STATUS_ORDER: Record<string, number> = {pending: 0, in_progress: 1, complete: 2, paid: 3};

export default function UnifiedJobList() {
  const {userProfile, user} = useAuth();
  const {theme, isDark} = useAppTheme();
  const insets = useSafeAreaInsets();
  const {workers} = useWorkers();
  const {jobs, loading, refreshing, loadingMore, hasMore, fetchJobs, onRefresh, loadMore} = useJobs({
    autoFetch: false,
  });

  const [filter, setFilter] = useState<ScopeFilter>('mine');
  const [tab, setTab] = useState<JobTab>('active');
  const [activeStatusFilter, setActiveStatusFilter] = useState<ActiveStatusFilter>('all');
  const [completedStatusFilter, setCompletedStatusFilter] = useState<CompletedStatusFilter>('all');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [missedCollapsed, setMissedCollapsed] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('scheduled');
  const [sortAsc, setSortAsc] = useState(true);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  const isAdmin = userProfile?.role === 'admin';
  const showWorkersTab = isAdmin && workers.length > 0;

  useEffect(() => {
    if (!isAdmin) setFilter('mine');
    else setFilter('all');
  }, [isAdmin]);

  useEffect(() => {
    if (!showWorkersTab && tab === 'workers') {
      setTab('active');
    }
  }, [showWorkersTab, tab]);

  useEffect(() => {
    if (!workers.length) {
      setSelectedWorkerId(null);
      return;
    }

    setSelectedWorkerId((current) =>
      current && workers.some((worker: any) => worker.id === current) ? current : workers[0].id,
    );
  }, [workers]);

  // First focus does a normal fetch (skeleton). Every focus after that - e.g.
  // coming back from a job detail - refetches silently so the list (and the
  // user's scroll position) stays exactly where it was.
  const hasFetchedRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (userProfile?.company_id) {
        fetchJobs({silent: hasFetchedRef.current});
        hasFetchedRef.current = true;
      }
    }, [userProfile?.company_id, fetchJobs])
  );

  // Live updates when jobs change (from other devices / workers)
  useRealtimeJobs(userProfile?.company_id, () => fetchJobs({silent: true}));

  const handleUpdateJobStatus = async (
    jobId: string,
    status: 'pending' | 'in_progress' | 'complete' | 'paid',
  ) => {
    const {error} = await supabase
      .from('jobs')
      .update({status})
      .eq('id', jobId)
      .eq('company_id', userProfile?.company_id);

    if (error) {
      Alert.alert('Error', 'Could not update job status.');
    } else {
      fetchJobs({silent: true});
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    Alert.alert('Delete Job', 'Are you sure you want to delete this job?', [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const jobToDelete = jobs.find((j) => j.id === jobId);

          // Best-effort: remove this job's photos from storage before deleting the record
          if (jobToDelete?.photos?.length) {
            try {
              const photoPaths = (jobToDelete.photos as string[])
                .map((ref) => {
                  const colonIdx = ref.indexOf(':');
                  return colonIdx !== -1 && !ref.includes('://') ? ref.slice(colonIdx + 1) : null;
                })
                .filter(Boolean) as string[];
              if (photoPaths.length) {
                await supabase.storage.from('job-photos').remove(photoPaths);
              }
            } catch {
              // best-effort - proceed with job deletion regardless
            }
          }

          const {error} = await supabase
            .from('jobs')
            .delete()
            .eq('id', jobId)
            .eq('company_id', userProfile?.company_id);

          if (error) {
            Alert.alert('Error', 'Could not delete job.');
          } else {
            fetchJobs({silent: true});
          }
        },
      },
    ]);
  };

  const STATUS_FLOW = ['pending', 'in_progress', 'complete', 'paid'] as const;

  const getNextStatus = (current: string) => {
    const idx = STATUS_FLOW.indexOf(current as any);
    return idx >= 0 && idx < STATUS_FLOW.length - 1 ? STATUS_FLOW[idx + 1] : null;
  };

  const getPrevStatus = (current: string) => {
    const idx = STATUS_FLOW.indexOf(current as any);
    return idx > 0 ? STATUS_FLOW[idx - 1] : null;
  };

  const scopedJobs = useMemo(() => {
    const base = filter === 'mine' && user
      ? jobs.filter((job) => Array.isArray(job.assigned_to) && job.assigned_to.includes(user.id))
      : jobs;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;

    return base.filter((job) => {
      const title = (job.title || '').toLowerCase();
      const ref = (job.reference || '').toLowerCase();
      const snapshot = job.customer_snapshot || {};
      const customerName = (snapshot.name || '').toLowerCase();
      const address = (snapshot.address || '').toLowerCase();
      return title.includes(q) || ref.includes(q) || customerName.includes(q) || address.includes(q);
    });
  }, [filter, jobs, user, searchQuery]);

  // Apply the user-selected sort to a job list.
  const sortJobs = useCallback(<T extends any[]>(list: T): T => {
    const dir = sortAsc ? 1 : -1;
    return [...list].sort((a: any, b: any) => {
      switch (sortKey) {
        case 'created':
          return (new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()) * dir;
        case 'status':
          return ((STATUS_ORDER[a.status] ?? 99) - (STATUS_ORDER[b.status] ?? 99)) * dir;
        case 'customer':
          return (a.customer_snapshot?.name || '').localeCompare(b.customer_snapshot?.name || '') * dir;
        case 'scheduled':
        default:
          return ((a.scheduled_date || 0) - (b.scheduled_date || 0)) * dir;
      }
    }) as T;
  }, [sortKey, sortAsc]);

  const allActiveJobs = useMemo(() => scopedJobs.filter((job) => !DONE_STATUSES.has(job.status)), [scopedJobs]);
  const allCompletedJobs = useMemo(() => scopedJobs.filter((job) => DONE_STATUSES.has(job.status)), [scopedJobs]);

  // Status chip filters applied per tab (e.g. hide paid jobs on Completed).
  const activeJobs = useMemo(
    () => (activeStatusFilter === 'all' ? allActiveJobs : allActiveJobs.filter((job) => job.status === activeStatusFilter)),
    [allActiveJobs, activeStatusFilter],
  );
  const completedJobs = useMemo(
    () => sortJobs(completedStatusFilter === 'all' ? allCompletedJobs : allCompletedJobs.filter((job) => job.status === completedStatusFilter)),
    [allCompletedJobs, completedStatusFilter, sortJobs],
  );

  const statusChips = useMemo(() => {
    if (tab === 'active') {
      const pending = allActiveJobs.filter((job) => job.status === 'pending').length;
      const inProgress = allActiveJobs.filter((job) => job.status === 'in_progress').length;
      return [
        {key: 'all', label: `All (${allActiveJobs.length})`},
        {key: 'pending', label: `Pending (${pending})`},
        {key: 'in_progress', label: `In progress (${inProgress})`},
      ];
    }
    if (tab === 'completed') {
      const unpaid = allCompletedJobs.filter((job) => job.status === 'complete').length;
      const paid = allCompletedJobs.filter((job) => job.status === 'paid').length;
      return [
        {key: 'all', label: `All (${allCompletedJobs.length})`},
        {key: 'complete', label: `Unpaid (${unpaid})`},
        {key: 'paid', label: `Paid (${paid})`},
      ];
    }
    return [];
  }, [tab, allActiveJobs, allCompletedJobs]);

  const selectedStatusChip = tab === 'active' ? activeStatusFilter : completedStatusFilter;
  const onSelectStatusChip = (key: string) => {
    if (tab === 'active') setActiveStatusFilter(key as ActiveStatusFilter);
    else if (tab === 'completed') setCompletedStatusFilter(key as CompletedStatusFilter);
  };

  // How many non-default filter/sort controls are active — drives the badge on
  // the Filter & Sort button.
  const activeControlsCount = useMemo(() => {
    let n = 0;
    if (isAdmin && filter !== 'all') n += 1;
    if (selectedStatusChip !== 'all') n += 1;
    if (sortKey !== 'scheduled' || !sortAsc) n += 1;
    return n;
  }, [isAdmin, filter, selectedStatusChip, sortKey, sortAsc]);

  // Split active jobs into missed (scheduled before today, still open) and
  // upcoming (today + future). Shown as separate sections on the Active tab.
  const {missedJobs, upcomingJobs} = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const startMs = startOfToday.getTime();
    const missed: typeof activeJobs = [];
    const upcoming: typeof activeJobs = [];
    for (const job of activeJobs) {
      if (job.scheduled_date < startMs) missed.push(job);
      else upcoming.push(job);
    }
    // Missed always shows most-recently-missed first; upcoming honours the
    // user's chosen sort.
    missed.sort((a, b) => b.scheduled_date - a.scheduled_date);
    return {missedJobs: missed, upcomingJobs: sortJobs(upcoming)};
  }, [activeJobs, sortJobs]);
  const selectedWorker = workers.find((worker: any) => worker.id === selectedWorkerId) || null;
  const selectedWorkerJobs = useMemo(() => {
    if (!selectedWorkerId) return [];
    return jobs.filter((job) => Array.isArray(job.assigned_to) && job.assigned_to.includes(selectedWorkerId));
  }, [jobs, selectedWorkerId]);

  const workerActiveJobs = useMemo(
    () => sortJobs(selectedWorkerJobs.filter((job) => !DONE_STATUSES.has(job.status))),
    [selectedWorkerJobs, sortJobs],
  );
  const workerCompletedJobs = useMemo(
    () => sortJobs(selectedWorkerJobs.filter((job) => DONE_STATUSES.has(job.status))),
    [selectedWorkerJobs, sortJobs],
  );

  const listRows = useMemo(() => {
    if (tab === 'workers') {
      return [
        ...(workerActiveJobs.length > 0 ? [{type: 'section' as const, key: 'section-worker-active', title: 'Active Jobs'}] : []),
        ...workerActiveJobs.map((job) => ({type: 'job' as const, key: `worker-job-${job.id}`, item: job})),
        ...(workerCompletedJobs.length > 0 ? [{type: 'section' as const, key: 'section-worker-completed', title: 'Completed Jobs'}] : []),
        ...workerCompletedJobs.map((job) => ({type: 'job' as const, key: `worker-job-complete-${job.id}`, item: job})),
      ];
    }

    if (tab === 'completed') {
      return completedJobs.map((job) => ({type: 'job' as const, key: `completed-job-${job.id}`, item: job}));
    }

    // Active tab: render "Missed Jobs" (if any, collapsible) above "Upcoming Jobs".
    return [
      ...(missedJobs.length > 0
        ? [{type: 'section' as const, key: 'section-missed', title: `Missed Jobs (${missedJobs.length})`, accent: 'missed' as const, collapsible: true}]
        : []),
      ...(missedCollapsed ? [] : missedJobs.map((job) => ({type: 'job' as const, key: `missed-job-${job.id}`, item: job}))),
      ...(upcomingJobs.length > 0
        ? [{type: 'section' as const, key: 'section-upcoming', title: 'Upcoming Jobs'}]
        : []),
      ...upcomingJobs.map((job) => ({type: 'job' as const, key: `upcoming-job-${job.id}`, item: job})),
    ];
  }, [tab, workerActiveJobs, workerCompletedJobs, completedJobs, missedJobs, upcomingJobs, missedCollapsed]);

  const visibleCount = tab === 'workers'
    ? selectedWorkerJobs.length
    : tab === 'completed'
      ? completedJobs.length
      : activeJobs.length;

  const renderJobRow = (item: any, index: number, isMissed = false) => {
    const scheduledAt = new Date(item.scheduled_date);
    const time = scheduledAt.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
    const dateStr = scheduledAt.toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
    const hasCustomer = !!item.customer_snapshot?.name;
    const isExpanded = expandedJobId === item.id;
    const jobAddress = item.customer_snapshot?.address || item.job_address?.address_line_1 || '';

    const nextStatus = getNextStatus(item.status);
    const prevStatus = getPrevStatus(item.status);

    return (
      <Animated.View entering={FadeInDown.delay(Math.min(index * 30, 200)).duration(300)}>
        <SwipeableJobCard
          status={item.status}
          isAdmin={isAdmin}
          onAdvanceStatus={() => {
            if (nextStatus) handleUpdateJobStatus(item.id, nextStatus);
          }}
          onRevertStatus={() => {
            if (prevStatus) handleUpdateJobStatus(item.id, prevStatus);
          }}
          onDelete={() => handleDeleteJob(item.id)}
        >
          <TouchableOpacity
            style={[
              styles.card,
              isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border},
            ]}
            onPress={() => router.push({pathname: '/(app)/jobs/[id]', params: {id: item.id, from: 'jobs'}} as any)}
            activeOpacity={0.72}
          >
            <View style={styles.jobRow}>
              <View style={styles.timeCol}>
                <Text style={[styles.timeText, {color: theme.text.title}]}>{time}</Text>
                <Text style={[styles.timeDate, {color: theme.text.muted}]}>{dateStr}</Text>
              </View>

              <View style={styles.jobInfo}>
                <Text style={[styles.jobTitle, {color: theme.text.title}]} numberOfLines={2}>{item.title}</Text>
                <Text style={[styles.customer, {color: hasCustomer ? theme.text.body : theme.text.muted}]} numberOfLines={1}>
                  {hasCustomer ? item.customer_snapshot.name : 'No customer'}
                </Text>
              </View>

              <View style={styles.rowRight}>
                <View
                  style={[
                    styles.statusPill,
                    item.status === 'complete' || item.status === 'paid'
                      ? styles.statusPillComplete
                      : item.status === 'in_progress'
                        ? styles.statusPillInProgress
                        : styles.statusPillPending,
                  ]}
                >
                  <Text
                    style={[
                      styles.status,
                      item.status === 'complete' || item.status === 'paid'
                        ? styles.statusTextComplete
                        : item.status === 'in_progress'
                          ? styles.statusTextInProgress
                          : styles.statusTextPending,
                    ]}
                    numberOfLines={1}
                  >
                    {item.status.replace('_', ' ')}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setExpandedJobId(isExpanded ? null : item.id)}
                  hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                  style={styles.chevronBtn}
                  accessibilityLabel={isExpanded ? 'Collapse job details' : 'Expand job details'}
                >
                  <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={theme.text.muted} />
                </TouchableOpacity>
              </View>
            </View>

            {isExpanded ? (
              <Animated.View entering={FadeInDown.duration(160)} style={[styles.expandedDetails, {borderTopColor: theme.surface.border}]}>
                {jobAddress ? (
                  <View style={styles.expandedRow}>
                    <Ionicons name="location-outline" size={15} color={theme.text.muted} />
                    <Text style={[styles.expandedText, {color: theme.text.body}]} numberOfLines={2}>{jobAddress}</Text>
                  </View>
                ) : null}
                {item.notes ? (
                  <View style={styles.expandedRow}>
                    <Ionicons name="document-text-outline" size={15} color={theme.text.muted} />
                    <Text style={[styles.expandedText, {color: theme.text.body}]} numberOfLines={3}>{item.notes}</Text>
                  </View>
                ) : null}
                {typeof item.price === 'number' && item.price > 0 ? (
                  <View style={styles.expandedRow}>
                    <Ionicons name="cash-outline" size={15} color={theme.text.muted} />
                    <Text style={[styles.expandedText, {color: theme.text.body}]}>£{item.price.toFixed(2)}</Text>
                  </View>
                ) : null}
                <TouchableOpacity
                  onPress={() => router.push({pathname: '/(app)/jobs/[id]', params: {id: item.id, from: 'jobs'}} as any)}
                  style={[styles.openJobBtn, {borderColor: theme.brand.primary}]}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.openJobText, {color: theme.brand.primary}]}>Open full job</Text>
                  <Ionicons name="arrow-forward" size={14} color={theme.brand.primary} />
                </TouchableOpacity>
              </Animated.View>
            ) : null}
          </TouchableOpacity>
        </SwipeableJobCard>
      </Animated.View>
    );
  };

  return (
    <View style={[styles.container, {paddingTop: insets.top + 8, backgroundColor: isDark ? theme.surface.base : '#F8F9FA'}]}>
      <LinearGradient
        colors={isDark ? [theme.surface.base, theme.surface.base, theme.surface.base] : theme.gradients.appBackground}
        start={{x: 0.5, y: 0}}
        end={{x: 0.5, y: 1}}
        style={StyleSheet.absoluteFill}
      />

      <Animated.View entering={FadeInDown.delay(40).springify()} style={styles.header}>
        <Text style={[styles.title, {color: theme.text.title}]}>Jobs</Text>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(50).springify()} style={styles.searchRowWrap}>
        <View style={[styles.searchBar, {flex: 1}, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
          <Ionicons name="search" size={16} color={theme.text.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search jobs, customers, address"
            placeholderTextColor={theme.text.muted}
            style={[styles.searchInput, {color: theme.text.title}]}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={theme.text.muted} />
            </TouchableOpacity>
          )}
        </View>
        {tab !== 'workers' && (
          <TouchableOpacity
            style={[styles.filterSortBtn, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}, activeControlsCount > 0 && {borderColor: theme.brand.primary}]}
            onPress={() => setShowSortMenu(true)}
            activeOpacity={0.75}
          >
            <Ionicons name="options-outline" size={18} color={activeControlsCount > 0 ? theme.brand.primary : theme.text.body} />
            {activeControlsCount > 0 ? (
              <View style={[styles.filterBadge, {backgroundColor: theme.brand.primary}]}>
                <Text style={styles.filterBadgeText}>{activeControlsCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        )}
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(60).springify()} style={styles.toggleWrap}>
        <SegmentedControl
          segments={[
            {key: 'active', label: `Active (${allActiveJobs.length})`},
            {key: 'completed', label: `Completed (${allCompletedJobs.length})`},
            ...(showWorkersTab ? [{key: 'workers', label: 'Workers'}] : []),
          ]}
          value={tab}
          onChange={(k) => setTab(k as JobTab)}
        />
      </Animated.View>

      {/* Filter & Sort bottom sheet — consolidates scope, status and sorting. */}
      <Modal visible={showSortMenu} transparent animationType="slide" onRequestClose={() => setShowSortMenu(false)}>
        <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={() => setShowSortMenu(false)}>
          <TouchableOpacity activeOpacity={1} style={[styles.sheet, isDark && {backgroundColor: theme.surface.card}]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, {color: theme.text.title}]}>Filter & Sort</Text>
              {activeControlsCount > 0 ? (
                <TouchableOpacity onPress={() => { if (isAdmin) setFilter('all'); if (tab === 'active') setActiveStatusFilter('all'); else if (tab === 'completed') setCompletedStatusFilter('all'); setSortKey('scheduled'); setSortAsc(true); }}>
                  <Text style={[styles.sheetReset, {color: theme.brand.primary}]}>Reset</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {isAdmin && (
              <>
                <Text style={[styles.sheetSectionLabel, {color: theme.text.muted}]}>Show</Text>
                <View style={styles.sheetChipRow}>
                  {[{key: 'all', label: 'All Jobs'}, {key: 'mine', label: 'My Jobs'}].map((opt) => {
                    const on = filter === opt.key;
                    return (
                      <TouchableOpacity key={opt.key} onPress={() => setFilter(opt.key as ScopeFilter)} activeOpacity={0.75}
                        style={[styles.sheetChip, {borderColor: on ? theme.brand.primary : theme.surface.border, backgroundColor: on ? theme.brand.primary + '1A' : 'transparent'}]}>
                        <Text style={[styles.sheetChipText, {color: on ? theme.brand.primary : theme.text.body}]}>{opt.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            {statusChips.length > 0 && (
              <>
                <Text style={[styles.sheetSectionLabel, {color: theme.text.muted}]}>Status</Text>
                <View style={styles.sheetChipRow}>
                  {statusChips.map((chip) => {
                    const on = chip.key === selectedStatusChip;
                    return (
                      <TouchableOpacity key={chip.key} onPress={() => onSelectStatusChip(chip.key)} activeOpacity={0.75}
                        style={[styles.sheetChip, {borderColor: on ? theme.brand.primary : theme.surface.border, backgroundColor: on ? theme.brand.primary + '1A' : 'transparent'}]}>
                        <Text style={[styles.sheetChipText, {color: on ? theme.brand.primary : theme.text.body}]}>{chip.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            <View style={styles.sheetSortHeader}>
              <Text style={[styles.sheetSectionLabel, {color: theme.text.muted, marginBottom: 0}]}>Sort by</Text>
              <TouchableOpacity onPress={() => setSortAsc((v) => !v)} style={[styles.sheetDirBtn, {borderColor: theme.surface.border}]} activeOpacity={0.75}>
                <Ionicons name={sortAsc ? 'arrow-up' : 'arrow-down'} size={14} color={theme.text.body} />
                <Text style={[styles.sheetChipText, {color: theme.text.body}]}>{sortAsc ? 'Ascending' : 'Descending'}</Text>
              </TouchableOpacity>
            </View>
            {SORT_OPTIONS.map((opt) => (
              <TouchableOpacity key={opt.key} style={styles.sheetSortItem} onPress={() => setSortKey(opt.key)} activeOpacity={0.7}>
                <Text style={[styles.sheetSortText, {color: theme.text.title}]}>{opt.label}</Text>
                {sortKey === opt.key ? <Ionicons name="checkmark" size={18} color={theme.brand.primary} /> : null}
              </TouchableOpacity>
            ))}

            <TouchableOpacity style={[styles.sheetDone, {backgroundColor: theme.brand.primary}]} onPress={() => setShowSortMenu(false)} activeOpacity={0.85}>
              <Text style={styles.sheetDoneText}>Show results</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {showWorkersTab && tab === 'workers' ? (
        <Animated.View entering={FadeInDown.delay(90).springify()} style={styles.workerSection}>
          <FlatList
            horizontal
            data={workers}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.workerChipsRow}
            renderItem={({item}) => {
              const isActive = item.id === selectedWorkerId;
              return (
                <TouchableOpacity
                  style={[
                    styles.workerChip,
                    isActive
                      ? [styles.workerChipActive, isDark && {backgroundColor: 'rgba(255,255,255,0.12)', borderColor: theme.brand.primary}]
                      : [styles.workerChipInactive, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}],
                  ]}
                  onPress={() => setSelectedWorkerId(item.id)}
                  activeOpacity={0.75}
                >
                  <Ionicons name="person-outline" size={14} color={isActive ? theme.brand.primary : theme.text.muted} />
                  <Text style={[styles.workerChipText, {color: isActive ? theme.brand.primary : theme.text.body}]}>
                    {item.display_name || 'Worker'}
                  </Text>
                </TouchableOpacity>
              );
            }}
          />
          {selectedWorker ? (
            <Text style={[styles.workerHint, {color: theme.text.muted}]}>Showing {selectedWorker.display_name}’s jobs</Text>
          ) : null}
        </Animated.View>
      ) : null}

      {loading ? (
        <View style={{paddingHorizontal: 16, marginTop: 8}}>
          <SkeletonList count={6} />
        </View>
      ) : (
        <FlatList
          data={listRows}
          keyExtractor={(item) => item.key}
          contentContainerStyle={{paddingHorizontal: 16, paddingBottom: 120}}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.brand.primary} />}
          renderItem={({item, index}) => {
            if (item.type === 'section') {
              const isMissedSection = (item as any).accent === 'missed';
              const collapsible = (item as any).collapsible;
              return (
                <TouchableOpacity
                  style={styles.sectionHeaderRow}
                  activeOpacity={collapsible ? 0.6 : 1}
                  disabled={!collapsible}
                  onPress={collapsible ? () => setMissedCollapsed((c) => !c) : undefined}
                >
                  <Text style={[styles.sectionHeaderText, {color: isMissedSection ? (isDark ? '#F87171' : '#DC2626') : theme.text.title}]}>
                    {item.title}
                  </Text>
                  {collapsible ? (
                    <Ionicons name={missedCollapsed ? 'chevron-down' : 'chevron-up'} size={16} color={isDark ? '#F87171' : '#DC2626'} />
                  ) : null}
                </TouchableOpacity>
              );
            }
            return renderJobRow(item.item, index, item.key.startsWith('missed-job-'));
          }}
          ListFooterComponent={
            hasMore ? (
              <TouchableOpacity
                style={{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
                  gap: 8, paddingVertical: 14, marginHorizontal: 0, marginTop: 8, marginBottom: 20,
                  borderRadius: 14, backgroundColor: UI.surface.primaryLight,
                  borderWidth: 1, borderColor: '#C7D2FE',
                }}
                onPress={loadMore}
                activeOpacity={0.7}
              >
                {loadingMore ? (
                  <ActivityIndicator size="small" color={UI.brand.primary} />
                ) : (
                  <>
                    <Ionicons name="chevron-down-outline" size={18} color={UI.brand.primary} />
                    <Text style={{fontSize: 14, fontWeight: '600', color: UI.brand.primary}}>Load more jobs</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : jobs.length > 0 ? (
              <Text style={{textAlign: 'center', color: theme.text.muted, fontSize: 13, paddingVertical: 16}}>
                All jobs loaded
              </Text>
            ) : null
          }
          ListEmptyComponent={
            <View style={[styles.emptyCard, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
              <Ionicons name={tab === 'workers' ? 'people-outline' : 'briefcase-outline'} size={32} color={theme.surface.border} />
              <Text style={[styles.empty, {color: theme.text.muted}]}>
                {tab === 'completed'
                  ? completedStatusFilter === 'paid'
                    ? 'No paid jobs found.'
                    : completedStatusFilter === 'complete'
                      ? 'No unpaid jobs found.'
                      : 'No completed jobs found.'
                  : tab === 'workers'
                    ? (selectedWorker ? `No jobs found for ${selectedWorker.display_name}.` : 'No worker selected.')
                    : activeStatusFilter === 'pending'
                      ? 'No pending jobs found.'
                      : activeStatusFilter === 'in_progress'
                        ? 'No jobs in progress.'
                        : 'No active jobs found.'}
              </Text>
            </View>
          }
        />
      )}

      {/* First-run onboarding */}
      <Onboarding screenKey="jobs" tips={JOBS_TIPS} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#F8F9FA'},
  header: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {fontFamily: 'ClashDisplay-Semibold', fontSize: 30, color: UI.text.title},
  subtitle: {fontSize: 13, color: UI.text.muted, marginTop: 2},
  countBadge: {
    minWidth: 42,
    height: 32,
    borderRadius: 999,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(15,23,42,0.04)',
  },
  countText: {color: UI.text.title, fontSize: 13, fontWeight: '700'},
  sectionHeaderRow: {paddingTop: 6, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  sectionHeaderText: {fontSize: 14, fontWeight: '700'},
  toggleWrap: {paddingHorizontal: 16, marginBottom: 12},
  searchRowWrap: {paddingHorizontal: 16, marginTop: 4, marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 10},
  filterSortBtn: {
    width: 44, height: 44, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: 'rgba(15,23,42,0.08)',
  },
  filterBadge: {position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4},
  filterBadgeText: {color: '#fff', fontSize: 11, fontWeight: '800'},
  searchWrap: {paddingHorizontal: 16, marginTop: 4, marginBottom: 10},
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(15,23,42,0.06)',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  searchInput: {flex: 1, fontSize: 14, fontWeight: '500', paddingVertical: 0},
  workerSection: {marginBottom: 10},
  workerChipsRow: {paddingHorizontal: 16, gap: 8},
  workerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  workerChipActive: {
    backgroundColor: UI.surface.primaryLight,
    borderColor: '#C7D2FE',
  },
  workerChipInactive: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(15,23,42,0.06)',
  },
  workerChipText: {fontSize: 13, fontWeight: '700'},
  filterChipsRow: {flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginBottom: 12},
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipActive: {
    backgroundColor: UI.surface.primaryLight,
    borderColor: '#C7D2FE',
  },
  filterChipInactive: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(15,23,42,0.06)',
  },
  filterChipText: {fontSize: 12, fontWeight: '700'},
  workerHint: {paddingHorizontal: 16, marginTop: 8, fontSize: 12, fontWeight: '500'},
  toggleContainer: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.66)',
    borderRadius: 14,
    padding: 4,
    gap: 4,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  toggleBtn: {flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center'},
  toggleActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 3},
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  toggleText: {fontSize: 13},
  toggleTextActive: {fontWeight: '700', color: '#111111'},
  toggleTextInactive: {fontWeight: '400', color: '#6B7280'},
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  jobRow: {flexDirection: 'row', alignItems: 'flex-start', gap: 12},
  timeCol: {width: 50, alignItems: 'flex-start', paddingTop: 1},
  timeText: {fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums']},
  timeDate: {fontSize: 11, marginTop: 2, fontVariant: ['tabular-nums']},
  jobInfo: {flex: 1},
  rowRight: {alignItems: 'flex-end', gap: 6},
  statusPill: {
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillPending: {backgroundColor: 'rgba(217,119,6,0.14)'},
  statusPillInProgress: {backgroundColor: 'rgba(37,99,235,0.14)'},
  statusPillComplete: {backgroundColor: 'rgba(16,185,129,0.16)'},
  status: {fontSize: 11, fontWeight: '800', textTransform: 'capitalize'},
  statusTextPending: {color: '#B45309'},
  statusTextInProgress: {color: '#2563EB'},
  statusTextComplete: {color: '#059669'},
  chevronBtn: {padding: 2},
  jobTitle: {fontSize: 16, fontWeight: '700', lineHeight: 21},
  customer: {fontSize: 13, marginTop: 3},
  noCustomer: {fontStyle: 'italic', color: '#9CA3AF'},
  openJobBtn: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1.5, borderRadius: 10, paddingVertical: 9, marginTop: 6},
  openJobText: {fontSize: 13, fontWeight: '700'},
  // Sort control
  sortRow: {flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginBottom: 10},
  sortBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 10, borderWidth: 1, borderColor: UI.surface.border, backgroundColor: '#fff',
  },
  sortBtnText: {fontSize: 13, fontWeight: '600'},
  sortDirBtn: {
    alignItems: 'center', justifyContent: 'center',
    width: 36, paddingVertical: 8,
    borderRadius: 10, borderWidth: 1, borderColor: UI.surface.border, backgroundColor: '#fff',
  },
  sortBackdrop: {flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', paddingHorizontal: 40},
  sortMenu: {backgroundColor: '#fff', borderRadius: 16, paddingVertical: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: 'transparent'},
  sortMenuTitle: {fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 4},
  sortMenuItem: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 13},
  sortMenuItemText: {fontSize: 15, fontWeight: '600'},
  // Filter & Sort bottom sheet
  sheetBackdrop: {flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end'},
  sheet: {backgroundColor: '#fff', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 34},
  sheetHandle: {alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(148,163,184,0.5)', marginBottom: 14},
  sheetHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8},
  sheetTitle: {fontSize: 19, fontWeight: '800'},
  sheetReset: {fontSize: 14, fontWeight: '700'},
  sheetSectionLabel: {fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 14, marginBottom: 8},
  sheetChipRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  sheetChip: {borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9},
  sheetChipText: {fontSize: 13, fontWeight: '700'},
  sheetSortHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 4},
  sheetDirBtn: {flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6},
  sheetSortItem: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(148,163,184,0.2)'},
  sheetSortText: {fontSize: 15, fontWeight: '600'},
  sheetDone: {borderRadius: 12, paddingVertical: 15, alignItems: 'center', marginTop: 18},
  sheetDoneText: {color: '#fff', fontSize: 15, fontWeight: '700'},
  // Expanded job details
  expandedDetails: {marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 7},
  expandedRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  expandedText: {fontSize: 13, flex: 1},
  expandedHint: {fontSize: 11, fontStyle: 'italic', marginTop: 2},
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 28,
    marginTop: 8,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  empty: {textAlign: 'center', color: UI.text.muted, fontWeight: '600'},

});