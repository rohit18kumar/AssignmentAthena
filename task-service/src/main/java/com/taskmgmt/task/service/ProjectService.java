package com.taskmgmt.task.service;

import com.taskmgmt.task.dto.AddMemberRequest;
import com.taskmgmt.task.dto.CreateProjectRequest;
import com.taskmgmt.task.dto.ProjectDto;
import com.taskmgmt.task.dto.ProjectMemberDto;
import com.taskmgmt.task.entity.MemberRole;
import com.taskmgmt.task.entity.Project;
import com.taskmgmt.task.entity.ProjectMember;
import com.taskmgmt.task.repository.ProjectMemberRepository;
import com.taskmgmt.task.repository.ProjectRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class ProjectService {

    private final ProjectRepository projectRepository;
    private final ProjectMemberRepository projectMemberRepository;

    public ProjectService(ProjectRepository projectRepository, ProjectMemberRepository projectMemberRepository) {
        this.projectRepository = projectRepository;
        this.projectMemberRepository = projectMemberRepository;
    }

    /**
     * Lists projects the current user is a member of, paginated.
     * We first fetch the user's project IDs from project_members, then
     * query projects by those IDs using a paginated repository method.
     */
    @Transactional(readOnly = true)
    public Page<ProjectDto> listByUser(Long userId, int page, int size) {
        List<Long> projectIds = projectMemberRepository.findByUserId(userId)
                .stream().map(ProjectMember::getProjectId).toList();
        if (projectIds.isEmpty()) return Page.empty();
        return projectRepository.findByIdInOrderByCreatedAtDesc(projectIds, PageRequest.of(page, size))
                .map(this::toDto);
    }

    @Transactional(readOnly = true)
    public ProjectDto getById(Long id, Long userId) {
        Project project = projectRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Project not found"));
        requireMembership(id, userId);
        return toDto(project);
    }

    /**
     * Creates a project and automatically adds the creator as OWNER.
     * Only the creator (OWNER) can later add or remove members.
     */
    @Transactional
    public ProjectDto create(CreateProjectRequest request, Long userId) {
        Project project = new Project();
        project.setName(request.name());
        project.setDescription(request.description());
        project.setCreatedById(userId);
        project = projectRepository.save(project);

        ProjectMember ownerMembership = new ProjectMember();
        ownerMembership.setProjectId(project.getId());
        ownerMembership.setUserId(userId);
        ownerMembership.setRole(MemberRole.OWNER);
        projectMemberRepository.save(ownerMembership);

        return toDto(project);
    }

    @Transactional
    public ProjectDto update(Long id, CreateProjectRequest request, Long userId) {
        Project project = projectRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Project not found"));
        requireOwner(id, userId);
        project.setName(request.name());
        project.setDescription(request.description());
        return toDto(projectRepository.save(project));
    }

    @Transactional
    public void delete(Long id, Long userId) {
        projectRepository.findById(id).orElseThrow(() -> new IllegalArgumentException("Project not found"));
        requireOwner(id, userId);
        projectRepository.deleteById(id);
    }

    // ── Member management ──────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public List<ProjectMemberDto> listMembers(Long projectId, Long userId) {
        requireMembership(projectId, userId);
        return projectMemberRepository.findByProjectId(projectId).stream()
                .map(m -> new ProjectMemberDto(m.getUserId(), m.getRole(), m.getJoinedAt()))
                .toList();
    }

    @Transactional
    public ProjectMemberDto addMember(Long projectId, AddMemberRequest request, Long userId) {
        requireOwner(projectId, userId);
        if (request.userId().equals(userId)) {
            throw new IllegalArgumentException("Owner is already a member");
        }
        if (projectMemberRepository.existsByProjectIdAndUserId(projectId, request.userId())) {
            throw new IllegalArgumentException("User is already a member of this project");
        }
        ProjectMember member = new ProjectMember();
        member.setProjectId(projectId);
        member.setUserId(request.userId());
        member.setRole(MemberRole.MEMBER);
        member = projectMemberRepository.save(member);
        return new ProjectMemberDto(member.getUserId(), member.getRole(), member.getJoinedAt());
    }

    @Transactional
    public void removeMember(Long projectId, Long targetUserId, Long requestingUserId) {
        requireOwner(projectId, requestingUserId);
        if (targetUserId.equals(requestingUserId)) {
            throw new IllegalArgumentException("Owner cannot remove themselves");
        }
        if (!projectMemberRepository.existsByProjectIdAndUserId(projectId, targetUserId)) {
            throw new IllegalArgumentException("User is not a member of this project");
        }
        projectMemberRepository.deleteByProjectIdAndUserId(projectId, targetUserId);
    }

    // ── Internal helpers ───────────────────────────────────────────────────────

    public void requireMembership(Long projectId, Long userId) {
        if (!projectMemberRepository.existsByProjectIdAndUserId(projectId, userId)) {
            throw new IllegalArgumentException("Project not found or access denied");
        }
    }

    public void requireOwner(Long projectId, Long userId) {
        if (!projectMemberRepository.existsByProjectIdAndUserIdAndRole(projectId, userId, MemberRole.OWNER)) {
            throw new IllegalArgumentException("Only the project owner can perform this action");
        }
    }

    private ProjectDto toDto(Project p) {
        return new ProjectDto(p.getId(), p.getName(), p.getDescription(), p.getCreatedById(), p.getCreatedAt());
    }
}
