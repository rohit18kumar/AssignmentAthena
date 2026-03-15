package com.taskmgmt.task.controller;

import com.taskmgmt.task.dto.AddMemberRequest;
import com.taskmgmt.task.dto.CreateProjectRequest;
import com.taskmgmt.task.dto.ProjectDto;
import com.taskmgmt.task.dto.ProjectMemberDto;
import com.taskmgmt.task.service.ProjectService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/projects")
public class ProjectController {

    private final ProjectService projectService;

    public ProjectController(ProjectService projectService) {
        this.projectService = projectService;
    }

    @GetMapping
    public ResponseEntity<Page<ProjectDto>> list(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "6") int size,
            Authentication auth) {
        return ResponseEntity.ok(projectService.listByUser(userId(auth), page, size));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ProjectDto> get(@PathVariable Long id, Authentication auth) {
        return ResponseEntity.ok(projectService.getById(id, userId(auth)));
    }

    @PostMapping
    public ResponseEntity<ProjectDto> create(@Valid @RequestBody CreateProjectRequest request, Authentication auth) {
        return ResponseEntity.ok(projectService.create(request, userId(auth)));
    }

    @PutMapping("/{id}")
    public ResponseEntity<ProjectDto> update(@PathVariable Long id, @Valid @RequestBody CreateProjectRequest request, Authentication auth) {
        return ResponseEntity.ok(projectService.update(id, request, userId(auth)));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id, Authentication auth) {
        projectService.delete(id, userId(auth));
        return ResponseEntity.noContent().build();
    }

    // ── Member management ──────────────────────────────────────────────────────

    @GetMapping("/{id}/members")
    public ResponseEntity<List<ProjectMemberDto>> listMembers(@PathVariable Long id, Authentication auth) {
        return ResponseEntity.ok(projectService.listMembers(id, userId(auth)));
    }

    @PostMapping("/{id}/members")
    public ResponseEntity<ProjectMemberDto> addMember(@PathVariable Long id,
                                                       @Valid @RequestBody AddMemberRequest request,
                                                       Authentication auth) {
        return ResponseEntity.ok(projectService.addMember(id, request, userId(auth)));
    }

    @DeleteMapping("/{id}/members/{userId}")
    public ResponseEntity<Void> removeMember(@PathVariable Long id,
                                              @PathVariable Long userId,
                                              Authentication auth) {
        projectService.removeMember(id, userId, userId(auth));
        return ResponseEntity.noContent().build();
    }

    private Long userId(Authentication auth) {
        return (Long) auth.getPrincipal();
    }
}
